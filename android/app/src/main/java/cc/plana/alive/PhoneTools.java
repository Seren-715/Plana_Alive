package cc.plana.alive;

import android.app.ActivityManager;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.StatFs;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.WindowManager;
import org.json.JSONObject;
import java.io.IOException;
import java.text.DateFormat;
import java.util.*;

final class PhoneTools {
    static JSONObject query(Context context,JSONObject call)throws Exception {
        String name=call.getString("name");JSONObject args=call.getJSONObject("args");
        if(args.length()!=0)throw new IOException("查询参数无效");
        if(name.equals("time"))return new JSONObject().put("iso",new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX",Locale.ROOT).format(new Date())).put("local",DateFormat.getDateTimeInstance().format(new Date())).put("timezone",TimeZone.getDefault().getID());
        if(name.equals("system_info")){
            ActivityManager.MemoryInfo memory=new ActivityManager.MemoryInfo();((ActivityManager)context.getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(memory);
            return new JSONObject().put("platform","android").put("release",Build.VERSION.RELEASE).put("sdk",Build.VERSION.SDK_INT).put("architecture",Build.SUPPORTED_ABIS[0]).put("logicalCores",Runtime.getRuntime().availableProcessors()).put("totalMemoryGiB",memory.totalMem/(double)(1L<<30)).put("availableMemoryGiB",memory.availMem/(double)(1L<<30)).put("uptimeHours",SystemClock.elapsedRealtime()/3600000.0);
        }
        if(name.equals("disk_space")){StatFs fs=new StatFs(Environment.getDataDirectory().getPath());return new JSONObject().put("volume","应用所在存储卷").put("totalBytes",fs.getTotalBytes()).put("availableBytes",fs.getAvailableBytes());}
        throw new IOException("手机不支持该查询工具");
    }
    static void action(PetSession session,String id,JSONObject call)throws Exception {
        String name=call.getString("name");JSONObject args=call.getJSONObject("args");Intent intent;String target;
        if(name.equals("open_app")&&args.length()==1&&args.getString("app").equals("settings")){intent=new Intent(Settings.ACTION_SETTINGS);target="系统设置";}
        else if(name.equals("open_url")&&args.length()==1){
            target=args.getString("url");java.net.URI uri=new java.net.URI(target);
            if(target.length()>2048||uri.getHost()==null||uri.getUserInfo()!=null||!Arrays.asList("https","http").contains(uri.getScheme()))throw new IOException("仅支持普通 HTTP(S) 网页");
            intent=new Intent(Intent.ACTION_VIEW,Uri.parse(target));
        }else if(name.equals("search_web")&&args.length()==1){
            target=args.getString("query");if(target.trim().isEmpty()||target.length()>200)throw new IOException("搜索关键词无效");
            intent=new Intent(Intent.ACTION_VIEW,Uri.parse("https://www.bing.com/search?q="+Uri.encode(target)));
        }else throw new IOException("手机不支持该操作");
        final Intent destination=intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);final String display=target;
        session.main.post(()->{
            if(session.cancelled.contains(id)){session.finishLocal(id,null,"已停止");return;}
            Context dialogContext=MainActivity.current!=null?MainActivity.current:session.context;
            if(((android.app.KeyguardManager)session.context.getSystemService(Context.KEYGUARD_SERVICE)).isKeyguardLocked()||session.pauseRequested){session.finishLocal(id,null,"设备已锁定或应用已暂停");return;}
            if(dialogContext==session.context&&(!PetService.active||!Settings.canDrawOverlays(session.context))){session.finishLocal(id,null,"请回到应用后再执行此操作");return;}
            AlertDialog dialog=new AlertDialog.Builder(dialogContext).setTitle("普拉娜 · 手机操作确认").setMessage("打开："+display+"\n\n本轮请求："+call.optString("userText","").substring(0,Math.min(500,call.optString("userText","").length()))).setNegativeButton("取消",(d,w)->session.finishLocal(id,null,"用户取消了操作")).setPositiveButton("执行一次",(d,w)->{
                if(session.cancelled.contains(id)||session.pauseRequested){session.finishLocal(id,null,"已停止");return;}
                try{session.keepTaskUntil=System.currentTimeMillis()+120000;session.context.startActivity(destination);session.finishLocal(id,new JSONObject().put("opened",display).put("notice","系统已接受打开请求，不代表已阅读网页内容。"),null);}catch(Exception e){session.finishLocal(id,null,"未找到可处理此操作的应用");}
            }).setOnCancelListener(d->session.finishLocal(id,null,"用户取消了操作")).create();
            if(dialogContext==session.context)dialog.getWindow().setType(WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY);
            session.toolDialogs.put(id,dialog);dialog.show();
        });
    }
}
