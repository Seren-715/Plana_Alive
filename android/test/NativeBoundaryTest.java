package cc.plana.alive;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

/** Host JVM checks only; does not start Android or emulate Keystore/accessibility. */
public final class NativeBoundaryTest {
    interface Attempt { void run()throws Exception; }
    static void reject(Attempt attempt)throws Exception {try{attempt.run();}catch(Exception expected){return;}throw new AssertionError("Expected rejection");}
    static void equal(Object a,Object b){if(!a.equals(b))throw new AssertionError(a+" != "+b);}
    public static void main(String[] arguments)throws Exception {
        equal(CustomApi.endpoint("https://example.com").toString(),"https://example.com/v1/chat/completions");
        equal(CustomApi.endpoint("https://example.com/v1/").toString(),"https://example.com/v1/chat/completions");
        equal(CustomApi.endpoint("http://127.0.0.1:8000/v1").toString(),"http://127.0.0.1:8000/v1/chat/completions");
        for(String url:Arrays.asList("http://example.com/v1","file:///secret","https://user:pass@example.com/v1","https://example.com/?token=secret"))reject(()->CustomApi.endpoint(url));
        for(String ip:Arrays.asList("0.0.0.0","10.0.0.1","127.0.0.1","169.254.169.254","172.16.0.1","192.168.0.1","100.64.0.1","198.51.100.1","203.0.113.1","::1","fc00::1","fe80::1","2001:db8::1","2002::1"))equal(PublicWebReader.publicAddress(InetAddress.getByName(ip)),false);
        equal(PublicWebReader.publicAddress(InetAddress.getByName("8.8.8.8")),true);
        equal(PublicWebReader.publicAddress(InetAddress.getByName("2606:4700:4700::1111")),true);
        for(String url:Arrays.asList("file:///secret","https://localhost/","https://x.local/","https://example.com:8443/","https://user:pass@example.com/","http://example.com/"))reject(()->PublicWebReader.publicURL(url));
        equal(PublicWebReader.publicURL("https://example.com/path?q=1").getHost(),"example.com");
        equal(PublicWebReader.plain("<script>doBad()</script><p>老师 &amp; &#x597d;</p>"),"老师 & 好");
        byte[] chunked=PublicWebReader.body(new ByteArrayInputStream("4\r\nWiki\r\n5\r\npedia\r\n0\r\n\r\n".getBytes(StandardCharsets.US_ASCII)),true);
        equal(new String(chunked,StandardCharsets.US_ASCII),"Wikipedia");
        reject(()->PublicWebReader.body(new ByteArrayInputStream("ffffff\r\n".getBytes(StandardCharsets.US_ASCII)),true));
        reject(()->PublicWebReader.body(new ByteArrayInputStream("4\r\nab".getBytes(StandardCharsets.US_ASCII)),true));
        reject(()->PublicWebReader.body(new ByteArrayInputStream(new byte[1048577]),false));
        System.out.println("PASS: native API URL policy; public address/redirect boundaries; safe text extraction; bounded HTTP/chunked bodies. No emulator used.");
    }
}
