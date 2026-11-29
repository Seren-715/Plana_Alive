package cc.plana.alive;

import android.content.Context;
import android.os.Build;
import android.util.AtomicFile;
import android.webkit.WebView;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.util.Iterator;

/** Bounded, private diagnostic events. Never receives message text, cookies or API bodies. */
final class ClientLog {
    private final AtomicFile file;private JSONArray events=new JSONArray();
    private String previous="";private long last=0;
    ClientLog(Context context){
        file=new AtomicFile(new File(context.getFilesDir(),"client-events.json"));
        try{byte[] bytes=file.readFully();if(bytes.length<=65536)events=new JSONArray(new String(bytes,"UTF-8"));}catch(Exception ignored){}
        final Thread.UncaughtExceptionHandler original=Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread,error)->{
            try{JSONObject data=new JSONObject().put("errorType",error.getClass().getSimpleName());
                if(error.getStackTrace().length>0){StackTraceElement frame=error.getStackTrace()[0];data.put("source",frame.getClassName()+"."+frame.getMethodName());data.put("line",Math.max(0,frame.getLineNumber()));}
                add("native_crash",data);
            }catch(Exception ignored){}finally{if(original!=null)original.uncaughtException(thread,error);}
        });
        add("app_start",new JSONObject());
    }
    synchronized void add(String event,JSONObject details){
        if(event==null||!event.matches("[a-zA-Z0-9_]{1,40}"))return;
        try{
            JSONObject safe=new JSONObject();Iterator<String> keys=details.keys();
            while(keys.hasNext()){
                String key=keys.next();Object value=details.get(key);
                if(key.equals("status")||key.equals("elapsedMs")||key.equals("line")){if(value instanceof Number){long n=((Number)value).longValue();if(n>=0&&n<=10000000)safe.put(key,n);}}
                else if(key.equals("route")){String route=String.valueOf(value);if(route.matches("/api/(inference/config|releases/latest|chat|tts|feedback|diagnostics/logs)"))safe.put(key,route);}
                else if(key.equals("errorType")||key.equals("source")){String s=String.valueOf(value);if(s.matches("[a-zA-Z0-9_.$:-]{1,160}"))safe.put(key,s);}
            }
            long stamp=System.currentTimeMillis();String fingerprint=event+safe;
            if(fingerprint.equals(previous)&&stamp-last<1000)return;previous=fingerprint;last=stamp;
            events.put(new JSONObject().put("time",stamp).put("event",event).put("details",safe));
            while(events.length()>120||events.toString().getBytes("UTF-8").length>48000)events.remove(0);
            FileOutputStream out=null;try{out=file.startWrite();out.write(events.toString().getBytes("UTF-8"));file.finishWrite(out);}catch(Exception error){if(out!=null)file.failWrite(out);}
        }catch(Exception ignored){}
    }
    void add(String event){add(event,new JSONObject());}
    synchronized String snapshot(){
        try{
            android.content.pm.PackageInfo webview=WebView.getCurrentWebViewPackage();
            JSONObject device=new JSONObject().put("sdk",Build.VERSION.SDK_INT).put("manufacturer",Build.MANUFACTURER).put("model",Build.MODEL).put("webview",webview==null?"unknown":webview.versionName);
            return new JSONObject().put("appVersion","android-0.2.1").put("device",device).put("events",new JSONArray(events.toString())).toString();
        }catch(Exception error){return "{}";}
    }
}
