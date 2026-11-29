package cc.plana.alive;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Native-only credentials. Neither the WebView nor cloud ever receives the key. */
final class CustomApi {
    private final SharedPreferences prefs;
    CustomApi(Context context){prefs=context.getSharedPreferences("custom-api",Context.MODE_PRIVATE);}
    private SecretKey key() throws Exception {
        KeyStore store=KeyStore.getInstance("AndroidKeyStore");store.load(null);
        if(store.containsAlias("plana-text-api"))return (SecretKey)store.getKey("plana-text-api",null);
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder("plana-text-api",KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }
    private String encrypt(String text)throws Exception {
        if(text.isEmpty())return "";
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,key());
        return Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+":"+Base64.encodeToString(cipher.doFinal(text.getBytes("UTF-8")),Base64.NO_WRAP);
    }
    private String decrypt(String text)throws Exception {
        if(text.isEmpty())return "";String[] parts=text.split(":",2);
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));
        return new String(cipher.doFinal(Base64.decode(parts[1],Base64.NO_WRAP)),"UTF-8");
    }
    static URI endpoint(String value)throws Exception {
        URI u=new URI(value);String host=u.getHost();
        boolean loopback="localhost".equalsIgnoreCase(host)||"127.0.0.1".equals(host)||"[::1]".equals(host)||"::1".equals(host);
        if(host==null||u.getUserInfo()!=null||u.getQuery()!=null||u.getFragment()!=null||!("https".equals(u.getScheme())||("http".equals(u.getScheme())&&loopback)))throw new IOException("自定义 API 须为 HTTPS 地址；本机回环服务可用 HTTP");
        String path=u.getPath()==null?"":u.getPath().replaceAll("/+$","");
        if(!path.endsWith("/chat/completions"))path=(path.isEmpty()?"/v1":path)+"/chat/completions";
        return new URI(u.getScheme(),null,host,u.getPort(),path,null,null);
    }
    private static String origin(String value)throws Exception{URI u=endpoint(value);return u.getScheme()+"://"+u.getHost()+":"+(u.getPort()<0?(u.getScheme().equals("https")?443:80):u.getPort());}
    synchronized JSONObject visible()throws Exception {
        String channel=prefs.getString("channel","cloud"),url=prefs.getString("url",""),model=prefs.getString("model","");
        return new JSONObject().put("channel",channel).put("url",url).put("model",model).put("promptMode",prefs.getString("promptMode","system")).put("hasApiKey",!prefs.getString("encryptedKey","").isEmpty()).put("ready",channel.equals("custom")&&!url.isEmpty()&&!model.isEmpty());
    }
    synchronized JSONObject save(JSONObject patch)throws Exception {
        java.util.Iterator<String> keys=patch.keys();while(keys.hasNext())if(!java.util.Arrays.asList("channel","url","model","promptMode","apiKey").contains(keys.next()))throw new IOException("自定义 API 设置无效");
        JSONObject next=visible();for(String name:new String[]{"channel","url","model","promptMode"})if(patch.has(name))next.put(name,field(patch,name,2048));
        String channel=next.getString("channel"),url=next.getString("url"),model=next.getString("model"),mode=next.getString("promptMode");
        if(!java.util.Arrays.asList("cloud","custom").contains(channel)||!java.util.Arrays.asList("system","task").contains(mode))throw new IOException("通道或提示模式无效");
        if(!url.isEmpty())endpoint(url);
        if(channel.equals("custom")&&(url.isEmpty()||model.isEmpty()))throw new IOException("请填写 API 地址和模型");
        String old=prefs.getString("url",""),encrypted=prefs.getString("encryptedKey","");
        if(!encrypted.isEmpty()&&!url.isEmpty()&&!old.isEmpty()&&!origin(old).equals(origin(url))&&!patch.has("apiKey"))throw new IOException("切换服务商时请重新填写或清除 Key");
        if(patch.has("apiKey"))encrypted=encrypt(field(patch,"apiKey",4000));
        if(!prefs.edit().putString("channel",channel).putString("url",url).putString("model",model).putString("promptMode",mode).putString("encryptedKey",encrypted).commit())throw new IOException("配置保存失败");
        return visible();
    }
    private String field(JSONObject patch,String name,int max)throws Exception{Object raw=patch.get(name);if(!(raw instanceof String))throw new IOException("配置格式无效");String s=((String)raw).trim();if(s.length()>max||s.matches("(?s).*[\\x00-\\x1f\\x7f].*"))throw new IOException("配置格式无效");return s;}
    synchronized HttpURLConnection connection()throws Exception {
        if(!prefs.getString("channel","cloud").equals("custom"))throw new IOException("当前未使用自定义 API");
        HttpURLConnection c=(HttpURLConnection)endpoint(prefs.getString("url","")).toURL().openConnection();
        c.setInstanceFollowRedirects(false);c.setConnectTimeout(12000);c.setReadTimeout(90000);c.setRequestMethod("POST");c.setDoOutput(true);
        c.setRequestProperty("Content-Type","application/json; charset=utf-8");
        String token;try{token=decrypt(prefs.getString("encryptedKey",""));}catch(Exception e){throw new IOException("API Key 无法解密，请重新填写");}
        if(!token.isEmpty())c.setRequestProperty("Authorization","Bearer "+token);return c;
    }
    JSONObject complete(HttpURLConnection c,JSONObject body)throws Exception {
        synchronized(this){body.put("model",prefs.getString("model",""));}body.put("stream",false);
        byte[] bytes=body.toString().getBytes("UTF-8");c.setFixedLengthStreamingMode(bytes.length);
        try(OutputStream out=c.getOutputStream()){out.write(bytes);}
        int status=c.getResponseCode();if(status!=200)throw new IOException("自定义 API 返回 HTTP "+status+"，请检查配置");
        ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buffer=new byte[8192];int n;
        try(InputStream in=c.getInputStream()){while((n=in.read(buffer))!=-1){if(out.size()+n>262144)throw new IOException("自定义 API 回复过大");out.write(buffer,0,n);}}
        String content=new JSONObject(new String(out.toByteArray(),"UTF-8")).getJSONArray("choices").getJSONObject(0).getJSONObject("message").getString("content");
        if(content.trim().isEmpty()||content.length()>24000)throw new IOException("自定义 API 回复格式无效");
        return new JSONObject().put("content",content);
    }
}
