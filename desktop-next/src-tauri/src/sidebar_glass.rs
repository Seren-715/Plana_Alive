//! Local-only desktop pixels. Exclude the panel only from this capturer, never
//! from Windows screenshots/recordings. No JPEG, base64 or full-size readback.
use crate::*;

#[derive(serde::Deserialize, Clone, Copy)]
pub struct Bounds { x:f64, y:f64, width:f64, height:f64 }
static FRAME_EPOCH:AtomicU64=AtomicU64::new(0);
// Quarter-size samples: radius 2 keeps desktop contours visible without the
// broad milky haze of the previous radius-5 kernel.
const GLASS_BLUR_RADIUS:usize=2;

// Three separable box passes approximate a Gaussian. Sliding sums make the
// work independent of blur radius and preserve constant colours at the edges.
fn blur_pass(source:&[u8],target:&mut [u8],width:usize,height:usize,horizontal:bool,radius:usize){
    let (lines,length,stride)=if horizontal{(height,width,4)}else{(width,height,width*4)};
    let kernel=(radius*2+1) as u32;
    for line in 0..lines {
        let base=if horizontal{line*width*4}else{line*4};
        for channel in 0..3 {
            let at=|position:usize|base+position*stride+channel;
            let mut sum=0u32;
            for tap in 0..radius*2+1{sum+=source[at(tap.saturating_sub(radius).min(length-1))] as u32;}
            for position in 0..length {
                target[at(position)]=(sum/kernel) as u8;
                sum-=source[at(position.saturating_sub(radius))] as u32;
                sum+=source[at((position+radius+1).min(length-1))] as u32;
            }
        }
    }
}

#[cfg(windows)]
mod desktop {
    use super::*;
    use std::sync::{mpsc,OnceLock};
    use windows_sys::Win32::{Foundation::*,Graphics::{Dwm::DwmFlush,Gdi::*},UI::{Magnification::*,WindowsAndMessaging::*}};

    struct Request { handle:isize,enabled:bool,bounds:Option<Bounds>,scale:f64,epoch:u64,reply:tokio::sync::oneshot::Sender<Result<Vec<u8>,String>> }
    static WORKER:OnceLock<Result<mpsc::SyncSender<Request>,String>>=OnceLock::new();
    thread_local! { static ACTIVE:std::cell::RefCell<Option<Arc<Mutex<Pixels>>>>=const { std::cell::RefCell::new(None) }; }

    // The magnifier and its backing buffers belong to one persistent thread.
    // No HWND or callback pointer is moved between Tauri blocking workers.
    pub async fn request(handle:isize,enabled:bool,bounds:Option<Bounds>,scale:f64)->Result<Vec<u8>,String>{
        let sender=WORKER.get_or_init(||{
            let (sender,receiver)=mpsc::sync_channel::<Request>(2);
            std::thread::Builder::new().name("plana-sidebar-glass".into()).spawn(move||{
                let mut session=None;
                while let Ok(request)=receiver.recv(){
                    if request.epoch!=FRAME_EPOCH.load(Ordering::Acquire){let _=request.reply.send(Ok(vec![]));continue;}
                    let result=(||{
                        restore_capture_visibility(request.handle)?;
                        if !request.enabled {session.take();return Ok(vec![]);}
                        let bounds=request.bounds.ok_or("缺少侧栏区域")?;
                        if session.is_none(){session=Some(Session::new()?);}
                        session.as_mut().unwrap().capture(request.handle,bounds,request.scale)
                    })();
                    let _=request.reply.send(result);
                }
            }).map_err(|e|format!("无法启动桌面玻璃取景线程：{e}"))?;
            Ok(sender)
        }).as_ref().map_err(Clone::clone)?;
        let (reply,result)=tokio::sync::oneshot::channel();
        let epoch=FRAME_EPOCH.fetch_add(1,Ordering::AcqRel)+1;
        sender.try_send(Request{handle,enabled,bounds,scale,epoch,reply}).map_err(|_|"桌面玻璃取景器正忙".to_string())?;
        result.await.map_err(|_|"桌面玻璃取景线程已退出".to_string())?
    }

    fn restore_capture_visibility(handle:isize)->Result<(),String>{unsafe{
        let hwnd=handle as HWND;let mut affinity=0;
        if GetWindowDisplayAffinity(hwnd,&mut affinity)==0||affinity!=WDA_NONE {
            if SetWindowDisplayAffinity(hwnd,WDA_NONE)==0{return Err("无法恢复窗口的截屏可见性".into());}
            DwmFlush();
        }
        Ok(())
    }}

    #[derive(Default)]
    struct Pixels { source_width:usize,source_height:usize,width:usize,height:usize,ready:bool,work:Vec<u8>,scratch:Vec<u8> }

    // Copy only the downsampled pixels while the source pointer is valid. The
    // magnifier supplies BGRA; it never changes the system-wide capture policy.
    unsafe extern "system" fn receive(_hwnd:HWND,source:*mut core::ffi::c_void,header:MAGIMAGEHEADER,_dest:*mut core::ffi::c_void,_dest_header:MAGIMAGEHEADER,_unclipped:RECT,_clipped:RECT,_dirty:HRGN)->i32{
        if source.is_null(){return 0;}
        // Windows may pass an internal magnifier HWND to this synchronous callback.
        let Some(data)=ACTIVE.with(|slot|slot.borrow().clone()) else{return 0;};
        let Ok(mut pixels)=data.lock() else{return 0;};
        let width=header.width as usize;let height=header.height as usize;let stride=header.stride as usize;let offset=header.offset as usize;
        let needed=offset.saturating_add(stride.saturating_mul(height.saturating_sub(1))).saturating_add(width.saturating_mul(4));
        if width!=pixels.source_width||height!=pixels.source_height||width==0||height==0||stride<width*4||needed>header.cbSize{return 0;}
        let source=std::slice::from_raw_parts(source as *const u8,needed);
        for y in 0..pixels.height {for x in 0..pixels.width {
            let from=offset+(y*height/pixels.height)*stride+(x*width/pixels.width)*4;
            let to=(y*pixels.width+x)*4;
            pixels.work[to..to+4].copy_from_slice(&source[from..from+4]);
        }}
        pixels.ready=true;1
    }

    struct Session { host:HWND,magnifier:HWND,pixels:Arc<Mutex<Pixels>> }
    impl Session {
        fn new()->Result<Self,String>{unsafe{
            if MagInitialize()==0{return Err("此系统无法初始化独立桌面取景器；窗口仍可正常截屏".into());}
            let host=CreateWindowExW(WS_EX_LAYERED|WS_EX_TOOLWINDOW,windows_sys::core::w!("STATIC"),windows_sys::core::w!("Plana sidebar capturer"),WS_POPUP,0,0,1,1,std::ptr::null_mut(),std::ptr::null_mut(),std::ptr::null_mut(),std::ptr::null());
            if host.is_null(){MagUninitialize();return Err("无法创建独立桌面取景器".into());}
            let magnifier=CreateWindowExW(0,WC_MAGNIFIER,windows_sys::core::w!(""),WS_CHILD|WS_VISIBLE,0,0,1,1,host,std::ptr::null_mut(),std::ptr::null_mut(),std::ptr::null());
            if magnifier.is_null(){DestroyWindow(host);MagUninitialize();return Err("无法创建桌面取景控件".into());}
            let session=Self{host,magnifier,pixels:Arc::new(Mutex::new(Pixels::default()))};

            if MagSetImageScalingCallback(magnifier,Some(receive))==0{return Err("系统不支持独立桌面取景；窗口仍可正常截屏".into());}
            // The host remains hidden. Only its callback is used, never a native
            // glass effect or a visible helper window in screenshots.
            Ok(session)
        }}

        fn capture(&mut self,handle:isize,bounds:Bounds,scale:f64)->Result<Vec<u8>,String>{unsafe{
            let started=std::time::Instant::now();let hwnd=handle as HWND;
            if IsWindowVisible(hwnd)==0||IsIconic(hwnd)!=0{return Ok(vec![]);}
            let mut rect:RECT=std::mem::zeroed();if GetClientRect(hwnd,&mut rect)==0{return Err("无法读取侧栏位置".into());}
            if ![bounds.x,bounds.y,bounds.width,bounds.height,scale].iter().all(|v|v.is_finite())||scale<=0.0{return Err("侧栏尺寸无效".into());}
            let x=(bounds.x*scale).round() as i32;let y=(bounds.y*scale).round() as i32;
            let width=(bounds.width*scale).round() as i32;let height=(bounds.height*scale).round() as i32;
            if x<0||y<0||width<1||height<1||width>800||height>4320||x>rect.right.saturating_sub(width)||y>rect.bottom.saturating_sub(height){return Err("侧栏区域超出窗口".into());}
            let mut origin=POINT{x,y};if ClientToScreen(hwnd,&mut origin)==0{return Err("无法定位桌面区域".into());}
            let sample_width=((width+3)/4) as usize;let sample_height=((height+3)/4) as usize;
            {
                let mut pixels=self.pixels.lock().map_err(|_|"桌面玻璃缓冲异常")?;
                pixels.source_width=width as usize;pixels.source_height=height as usize;pixels.width=sample_width;pixels.height=sample_height;pixels.ready=false;
                pixels.work.resize(sample_width*sample_height*4,0);pixels.scratch.resize(sample_width*sample_height*4,0);
            }
            // Filtering belongs to this hidden capturer only. External tools
            // continue seeing the panel with WDA_NONE, including during drags.
            let mut exclude=[hwnd,self.host];
            if MagSetWindowFilterList(self.magnifier,MW_FILTERMODE_EXCLUDE,exclude.len() as i32,exclude.as_mut_ptr())==0{return Err("桌面取景器无法过滤自身窗口".into());}
            SetWindowPos(self.host,std::ptr::null_mut(),0,0,width,height,SWP_NOMOVE|SWP_NOZORDER|SWP_NOACTIVATE);
            SetWindowPos(self.magnifier,std::ptr::null_mut(),0,0,width,height,SWP_NOZORDER|SWP_NOACTIVATE);
            let source=RECT{left:origin.x,top:origin.y,right:origin.x.saturating_add(width),bottom:origin.y.saturating_add(height)};
            ACTIVE.with(|slot|*slot.borrow_mut()=Some(self.pixels.clone()));
            let captured=MagSetWindowSource(self.magnifier,source);
            ACTIVE.with(|slot|slot.borrow_mut().take());
            if captured==0{return Err("桌面玻璃读取失败".into());}
            let mut pixels=self.pixels.lock().map_err(|_|"桌面玻璃缓冲异常")?;
            if !pixels.ready{return Err("独立桌面取景器未返回画面；窗口仍可正常截屏".into());}
            let Pixels{work,scratch,..}=&mut *pixels;
            for _ in 0..3 {
                blur_pass(work,scratch,sample_width,sample_height,true,GLASS_BLUR_RADIUS);
                blur_pass(scratch,work,sample_width,sample_height,false,GLASS_BLUR_RADIUS);
            }
            let mut output=Vec::with_capacity(12+work.len());
            output.extend_from_slice(&(sample_width as u32).to_le_bytes());output.extend_from_slice(&(sample_height as u32).to_le_bytes());
            output.extend_from_slice(&(started.elapsed().as_micros().min(u32::MAX as u128) as u32).to_le_bytes());
            for pixel in work.chunks_exact(4){output.extend_from_slice(&[pixel[2],pixel[1],pixel[0],255]);}
            Ok(output)
        }}
    }
    impl Drop for Session {fn drop(&mut self){unsafe{MagSetImageScalingCallback(self.magnifier,None);DestroyWindow(self.magnifier);DestroyWindow(self.host);MagUninitialize();}}}

    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn glass_excludes_only_its_own_view_and_keeps_external_capture_visible(){
            unsafe extern "system" fn paint(hwnd:HWND,message:u32,w:WPARAM,l:LPARAM)->LRESULT{
                if message==WM_PAINT {
                    let mut ps:PAINTSTRUCT=std::mem::zeroed();let dc=BeginPaint(hwnd,&mut ps);
                    let brush=CreateSolidBrush(if GetWindowLongPtrW(hwnd,GWLP_USERDATA)==1 {0x0000ff}else{0x00ff00});
                    let mut rect:RECT=std::mem::zeroed();GetClientRect(hwnd,&mut rect);FillRect(dc,&rect,brush);DeleteObject(brush);EndPaint(hwnd,&ps);return 0;
                }
                DefWindowProcW(hwnd,message,w,l)
            }
            unsafe{
                let name:Vec<u16>="PlanaGlassCaptureCompatibilityTest\0".encode_utf16().collect();
                let mut class:WNDCLASSW=std::mem::zeroed();class.lpfnWndProc=Some(paint);class.lpszClassName=name.as_ptr();
                assert_ne!(RegisterClassW(&class),0);
                let make=||CreateWindowExW(WS_EX_TOOLWINDOW|WS_EX_TOPMOST,name.as_ptr(),name.as_ptr(),WS_POPUP,20,20,192,600,std::ptr::null_mut(),std::ptr::null_mut(),std::ptr::null_mut(),std::ptr::null());
                let background=make();let panel=make();assert!(!background.is_null()&&!panel.is_null());
                struct Cleanup(HWND,HWND,Vec<u16>);impl Drop for Cleanup{fn drop(&mut self){unsafe{DestroyWindow(self.0);DestroyWindow(self.1);UnregisterClassW(self.2.as_ptr(),std::ptr::null_mut());}}}
                let _cleanup=Cleanup(panel,background,name);
                SetWindowLongPtrW(background,GWLP_USERDATA,1);
                ShowWindow(background,SW_SHOWNOACTIVATE);UpdateWindow(background);ShowWindow(panel,SW_SHOWNOACTIVATE);UpdateWindow(panel);DwmFlush();
                // Simulate upgrading from the old globally excluded window.
                assert_ne!(SetWindowDisplayAffinity(panel,WDA_EXCLUDEFROMCAPTURE),0);
                restore_capture_visibility(panel as isize).unwrap();
                let mut session=Session::new().unwrap();let mut timings=Vec::new();let mut allocation=std::ptr::null();
                for index in 0..32 {
                    let started=std::time::Instant::now();
                    let frame=session.capture(panel as isize,Bounds{x:0.0,y:0.0,width:192.0,height:600.0},1.0).unwrap();
                    if index>=2{timings.push(started.elapsed().as_secs_f64()*1000.0);}
                    assert_eq!(frame.len(),12+48*150*4);
                    let center=&frame[12+(75*48+24)*4..12+(75*48+24)*4+4];
                    assert!(center[0]>180&&center[1]<60&&center[2]<60,"glass must see the red background, not its own green window: {center:?}");
                    let mut affinity=99;assert_ne!(GetWindowDisplayAffinity(panel,&mut affinity),0);assert_eq!(affinity,WDA_NONE);
                    let screen=GetDC(std::ptr::null_mut());let pixel=GetPixel(screen,100,100);ReleaseDC(std::ptr::null_mut(),screen);
                    assert_eq!(pixel,0x00ff00,"external screenshots/recordings must still see the green panel during capture");
                    let pointer=session.pixels.lock().unwrap().work.as_ptr();if index==0{allocation=pointer;}else{assert_eq!(pointer,allocation,"reuse downsampled buffers");}
                }
                timings.sort_by(|a,b|a.total_cmp(b));println!("capture-compatible sidebar 192x600, debug: median={:.2}ms p95={:.2}ms",timings[15],timings[28]);
                assert!(session.capture(panel as isize,Bounds{x:f64::NAN,y:0.0,width:192.0,height:600.0},1.0).is_err());
                assert!(session.capture(panel as isize,Bounds{x:190.0,y:0.0,width:192.0,height:600.0},1.0).is_err());
                SetWindowPos(background,std::ptr::null_mut(),45,50,180,200,SWP_NOZORDER|SWP_NOACTIVATE);
                SetWindowPos(panel,std::ptr::null_mut(),45,50,180,200,SWP_NOZORDER|SWP_NOACTIVATE);
                UpdateWindow(background);UpdateWindow(panel);DwmFlush();
                let moved=session.capture(panel as isize,Bounds{x:0.0,y:0.0,width:180.0,height:200.0},1.0).unwrap();
                assert_eq!(moved.len(),12+45*50*4);
                assert!(moved[12+(25*45+22)*4]>180,"moving/resizing must update the sampled background");
                ShowWindow(panel,SW_HIDE);
                assert!(session.capture(panel as isize,Bounds{x:0.0,y:0.0,width:180.0,height:200.0},1.0).unwrap().is_empty());
                ShowWindow(panel,SW_SHOWNOACTIVATE);UpdateWindow(panel);DwmFlush();
                drop(session);let mut affinity=99;GetWindowDisplayAffinity(panel,&mut affinity);assert_eq!(affinity,WDA_NONE);
                // Exercise the actual persistent IPC worker. Pump the owner UI
                // thread as the real Tauri event loop does while awaiting IPC.
                let (sender,receiver)=mpsc::channel();let handle=panel as isize;
                let client=std::thread::spawn(move||{
                    let runtime=tokio::runtime::Builder::new_current_thread().build().unwrap();
                    let result=runtime.block_on(async{
                        for _ in 0..2 {
                            let frame=request(handle,true,Some(Bounds{x:0.0,y:0.0,width:180.0,height:200.0}),1.0).await?;
                            if frame.len()!=12+45*50*4||frame[12+(25*45+22)*4]<180{return Err("worker background mismatch".to_string());}
                            request(handle,false,None,1.0).await?;
                        }
                        Ok::<_,String>(())
                    });
                    sender.send(result).unwrap();
                });
                let deadline=std::time::Instant::now()+Duration::from_secs(10);
                loop {
                    match receiver.try_recv(){Ok(result)=>{result.unwrap();break;},Err(mpsc::TryRecvError::Disconnected)=>panic!("capture worker disconnected"),Err(_)=>{}}
                    assert!(std::time::Instant::now()<deadline,"capture worker must remain responsive");
                    let mut message:MSG=std::mem::zeroed();while PeekMessageW(&mut message,std::ptr::null_mut(),0,0,PM_REMOVE)!=0{TranslateMessage(&message);DispatchMessageW(&message);}
                    std::thread::sleep(Duration::from_millis(2));
                }
                client.join().unwrap();GetWindowDisplayAffinity(panel,&mut affinity);assert_eq!(affinity,WDA_NONE);
            }
        }
    }
}

#[tauri::command]
pub async fn sidebar_backdrop(window:WebviewWindow,enabled:bool,bounds:Option<Bounds>)->Result<tauri::ipc::Response,String>{
    authorize(&window)?;
    #[cfg(windows)] {
        let handle=window.hwnd().map_err(|e|e.to_string())?.0 as isize;let scale=window.scale_factor().map_err(|e|e.to_string())?;
        desktop::request(handle,enabled,bounds,scale).await.map(tauri::ipc::Response::new)
    }
    #[cfg(not(windows))] {let _=(enabled,bounds);Err("桌面玻璃目前仅支持 Windows".into())}
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lighter_glass_preserves_more_desktop_edge_contrast(){
        let mut source=vec![0u8;81*4];for x in 40..81{source[x*4]=255;}
        let filter=|radius|{let mut work=source.clone();let mut scratch=vec![0;work.len()];for _ in 0..3{blur_pass(&work,&mut scratch,81,1,true,radius);std::mem::swap(&mut work,&mut scratch);}work};
        let light=filter(GLASS_BLUR_RADIUS);let old=filter(5);
        assert!(light[36*4]<old[36*4]);assert!(light[44*4]>old[44*4]);
        assert!(light[39*4]>0&&light[40*4]<255,"keep a softened edge, not a sharp copy");
    }
    #[test]
    fn blur_preserves_colours_on_tiny_images_and_softens_edges(){
        let source=[17u8,51,99,255].repeat(6);let mut out=vec![0;source.len()];
        blur_pass(&source,&mut out,2,3,true,5);
        for pixel in out.chunks_exact(4){assert_eq!(&pixel[..3],&[17,51,99]);}
        let mut edge=vec![0u8;21*4];for x in 10..21{edge[x*4]=255;}
        let mut softened=vec![0u8;edge.len()];blur_pass(&edge,&mut softened,21,1,true,5);
        assert!(softened[9*4]>0&&softened[9*4]<255);assert!(softened[10*4]>softened[9*4]&&softened[10*4]<255);
    }
}
