package cc.plana.alive;

import android.app.*;
import android.content.*;
import android.content.res.Configuration;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;
import android.view.*;
import android.view.inputmethod.InputMethodManager;
import android.widget.FrameLayout;

public final class PetService extends Service {
    static boolean active=false;static PetService instance;
    private WindowManager manager;private WindowManager.LayoutParams layout;private FrameLayout root;
    private boolean locked=false,pass=false;private float scale=1;private boolean registered=false;
    private final BroadcastReceiver screen=new BroadcastReceiver(){@Override public void onReceive(Context c,Intent i){if(Intent.ACTION_SCREEN_OFF.equals(i.getAction()))PetSession.get(c).pause();else PetSession.get(c).resume();}};
    @Override public void onCreate(){
        super.onCreate();instance=this;
        PetSession.get(this).log.add("overlay_service_start");
        NotificationManager notifications=getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(new NotificationChannel("pet","悬浮角色控制",NotificationManager.IMPORTANCE_LOW));
        IntentFilter filter=new IntentFilter();filter.addAction(Intent.ACTION_SCREEN_OFF);filter.addAction(Intent.ACTION_USER_PRESENT);
        if(Build.VERSION.SDK_INT>=33)registerReceiver(screen,filter,Context.RECEIVER_NOT_EXPORTED);else registerReceiver(screen,filter);registered=true;
    }
    private PendingIntent action(String action,int id){return PendingIntent.getService(this,id,new Intent(this,PetService.class).setAction(action),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);}
    private Notification notification(){
        PendingIntent open=PendingIntent.getActivity(this,1,new Intent(this,MainActivity.class),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this,"pet").setSmallIcon(cc.plana.alive.R.drawable.ic_plana).setContentTitle("普拉娜正在陪伴你")
            .setContentText(pass?"点击穿透中 · 从通知恢复触摸":locked?"位置已锁定 · 点击可打开应用":"拖动角色移动 · 点击此处打开应用")
            .setContentIntent(open).setOngoing(true).setCategory(Notification.CATEGORY_SERVICE)
            .addAction(new Notification.Action.Builder(null,pass?"恢复触摸":"开启穿透",action("pass",2)).build())
            .addAction(new Notification.Action.Builder(null,locked?"解除锁定":"锁定位置",action("lock",3)).build())
            .addAction(new Notification.Action.Builder(null,"关闭角色",action("stop",4)).build()).build();
    }
    @Override public int onStartCommand(Intent intent,int flags,int id){
        if(!Settings.canDrawOverlays(this)){stopSelf();return START_NOT_STICKY;}
        startForeground(7,notification());active=true;
        if(root==null){
            manager=(WindowManager)getSystemService(WINDOW_SERVICE);root=new FrameLayout(this);
            layout=new WindowManager.LayoutParams(PetSession.get(this).prefs.getInt("overlayWidth",dp(240)),PetSession.get(this).prefs.getInt("overlayHeight",dp(370)),WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,PixelFormat.TRANSLUCENT);
            layout.gravity=Gravity.TOP|Gravity.LEFT;layout.softInputMode=WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE;
            layout.x=PetSession.get(this).prefs.getInt("overlayX",0);layout.y=PetSession.get(this).prefs.getInt("overlayY",dp(120));
            locked=PetSession.get(this).prefs.getBoolean("overlayLocked",false);clamp();manager.addView(root,layout);PetSession.get(this).attach(root,true);PetSession.get(this).resume();update();
        }
        String action=intent==null?"":intent.getAction();
        if("stop".equals(action)){stopSelf();return START_NOT_STICKY;}
        if("pass".equals(action))passthrough(!pass);
        if("lock".equals(action))lock(!locked);
        return START_NOT_STICKY;
    }
    private int dp(double n){return (int)Math.round(n*getResources().getDisplayMetrics().density);}
    private void clamp(){Point size=new Point();manager.getDefaultDisplay().getRealSize(size);layout.width=Math.min(layout.width,size.x);layout.height=Math.min(layout.height,Math.max(dp(180),size.y-dp(70)));layout.x=Math.max(0,Math.min(layout.x,size.x-layout.width));layout.y=Math.max(0,Math.min(layout.y,size.y-layout.height-dp(30)));}
    private void update(){if(root==null)return;clamp();manager.updateViewLayout(root,layout);getSystemService(NotificationManager.class).notify(7,notification());PetSession session=PetSession.get(this);session.prefs.edit().putInt("overlayWidth",layout.width).putInt("overlayHeight",layout.height).putInt("overlayX",layout.x).putInt("overlayY",layout.y).putBoolean("overlayLocked",locked).apply();session.evaluate("window.mobileWindow&&mobileWindow("+locked+","+pass+")");float density=getResources().getDisplayMetrics().density;session.evaluate("window.mobileGeometry&&mobileGeometry("+(layout.width/density)+","+(layout.height/density)+","+(layout.x/density)+","+(layout.y/density)+")");}
    void drag(double dx,double dy){if(locked||pass||!Double.isFinite(dx)||!Double.isFinite(dy)||Math.abs(dx)>1000||Math.abs(dy)>1000)return;layout.x+=dp(dx);layout.y+=dp(dy);clamp();manager.updateViewLayout(root,layout);PetSession.get(this).prefs.edit().putInt("overlayX",layout.x).putInt("overlayY",layout.y).apply();}
    void resize(double value){if(!Double.isFinite(value))return;scale=(float)Math.max(.7,Math.min(1.5,value));layout.width=dp(240*scale);layout.height=dp(370*scale);update();}
    void geometry(org.json.JSONObject value){double w=value.optDouble("width"),h=value.optDouble("height"),x=value.optDouble("x"),y=value.optDouble("y");if(!Double.isFinite(w)||!Double.isFinite(h)||!Double.isFinite(x)||!Double.isFinite(y))return;layout.width=dp(Math.max(180,Math.min(600,w)));layout.height=dp(Math.max(240,Math.min(1000,h)));layout.x=dp(Math.max(0,Math.min(10000,x)));layout.y=dp(Math.max(0,Math.min(10000,y)));update();}
    void focus(boolean value){if(value&&pass)return;if(value)layout.flags&=~WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;else{((InputMethodManager)getSystemService(INPUT_METHOD_SERVICE)).hideSoftInputFromWindow(root.getWindowToken(),0);layout.flags|=WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;}update();}
    void lock(boolean value){locked=value;update();}
    void passthrough(boolean value){pass=value;if(pass){focus(false);layout.flags|=WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;layout.alpha=.75f;}else{layout.flags&=~WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;layout.alpha=1f;}update();}
    @Override public void onConfigurationChanged(Configuration c){super.onConfigurationChanged(c);update();}
    @Override public void onDestroy(){
        PetSession.get(this).log.add("overlay_service_stop");
        active=false;instance=null;if(registered)unregisterReceiver(screen);
        if(root!=null){if(PetSession.get(this).web.getParent()==root){root.removeView(PetSession.get(this).web);PetSession.get(this).pause();}manager.removeView(root);}
        stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent){return null;}
}
