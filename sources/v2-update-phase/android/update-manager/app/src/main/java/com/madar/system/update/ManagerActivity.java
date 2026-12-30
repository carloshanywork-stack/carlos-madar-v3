package com.madar.system.update;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.util.Arrays;
import javax.net.ssl.HttpsURLConnection;

public final class ManagerActivity extends Activity {
    private WebView web;
    private File candidate;
    private String installTarget="candidate";
    private boolean downloading;
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        String origin=BuildConfig.UPDATE_WEB_ORIGIN;
        if (origin.isEmpty()) {
            TextView message=new TextView(this);
            message.setText("وجهة مدار الجديد غير مهيأة.");
            setContentView(message);return;
        }
        web=new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (sameOrigin(origin,request.getUrl().toString())) return null;
                return new WebResourceResponse("text/plain","UTF-8",403,"Forbidden",
                    java.util.Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !sameOrigin(origin,request.getUrl().toString());
            }
        });
        web.setDownloadListener((url,agent,disposition,mime,length)->{
            if (!sameOrigin(origin,url)) { show("وجهة التنزيل غير مسموحة.");return; }
            try {
                URI u=URI.create(url);
                if (!"/api/v3/app-releases/admin/download".equals(u.getPath()) &&
                    !"/api/v3/app-releases/rep/download".equals(u.getPath())) return;
            } catch (RuntimeException error) { return; }
            String cookie=CookieManager.getInstance().getCookie(url);
            if (cookie==null || downloading) return;
            downloading=true;
            new Thread(()->download(url,cookie)).start();
        });
        setContentView(web);web.loadUrl(origin);
    }
    private void show(String text) {
        runOnUiThread(()->new AlertDialog.Builder(this).setMessage(text).setPositiveButton("حسنًا",null).show());
    }
    private static String hex(byte[] bytes) {
        StringBuilder b=new StringBuilder();for(byte v:bytes)b.append(String.format("%02x",v));return b.toString();
    }
    @SuppressWarnings("deprecation")
    private Signature[] signatures(PackageInfo p) {
        return Build.VERSION.SDK_INT>=28 ? p.signingInfo.getApkContentsSigners() : p.signatures;
    }
    @SuppressWarnings("deprecation")
    private long version(PackageInfo p) {return Build.VERSION.SDK_INT>=28?p.getLongVersionCode():p.versionCode;}
    private void download(String url,String cookie) {
        File part=null;HttpsURLConnection c=null;
        try {
            c=(HttpsURLConnection)new URL(url).openConnection();
            c.setInstanceFollowRedirects(false);c.setConnectTimeout(20000);c.setReadTimeout(120000);
            c.setRequestProperty("Cookie",cookie);
            if(c.getResponseCode()!=200) throw new IOException();
            String expected=c.getHeaderField("X-Content-SHA256");
            if(expected==null || !expected.matches("[a-f0-9]{64}")) throw new IOException();
            File dir=new File(getCacheDir(),"updates");if(!dir.isDirectory() && !dir.mkdirs()) throw new IOException();
            part=File.createTempFile("download-",".part",dir);
            MessageDigest hash=MessageDigest.getInstance("SHA-256");
            try(InputStream in=c.getInputStream();FileOutputStream out=new FileOutputStream(part)) {
                byte[] buf=new byte[65536];int n;long total=0;
                while((n=in.read(buf))!=-1) {
                    total+=n;if(total>200L*1024*1024) throw new IOException();
                    hash.update(buf,0,n);out.write(buf,0,n);
                }
                out.getFD().sync();
            }
            if(!expected.equals(hex(hash.digest()))) throw new IOException();
            boolean rep=URI.create(url).getPath().contains("/rep/");
            int flags=Build.VERSION.SDK_INT>=28?PackageManager.GET_SIGNING_CERTIFICATES:PackageManager.GET_SIGNATURES;
            PackageManager pm=getPackageManager();
            PackageInfo incoming=pm.getPackageArchiveInfo(part.getAbsolutePath(),flags);
            String expectedPackage=rep?"com.madar.update.rep":getPackageName();
            if(incoming==null || !expectedPackage.equals(incoming.packageName)) throw new IOException();
            try {
                PackageInfo installed=pm.getPackageInfo(expectedPackage,flags);
                if(version(incoming)<=version(installed) || !Arrays.equals(signatures(incoming),signatures(installed)))
                    throw new IOException();
            } catch(PackageManager.NameNotFoundException firstInstall) {
                if(!rep) throw new IOException();
            }
            File done=new File(dir,rep?"rep.apk":"candidate.apk");
            if(done.exists() && !done.delete() || !part.renameTo(done)) throw new IOException();
            part=null;candidate=done;installTarget=rep?"rep":"candidate";
            runOnUiThread(()->new AlertDialog.Builder(this).setMessage(rep?"تثبيت تطبيق المندوب؟":"تثبيت تحديث الإدارة؟")
                .setNegativeButton("إلغاء",null).setPositiveButton("متابعة",(d,w)->install()).show());
        } catch(Exception error) { show("تعذر تنزيل التحديث أو التحقق منه."); }
        finally { if(part!=null)part.delete();if(c!=null)c.disconnect();runOnUiThread(()->downloading=false); }
    }
    private void install() {
        if(candidate==null || !candidate.isFile()) return;
        if(Build.VERSION.SDK_INT>=26 && !getPackageManager().canRequestPackageInstalls()) {
            startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+getPackageName())));
            show("بعد السماح بالتثبيت، ارجع وأعد تنزيل التحديث.");return;
        }
        Intent intent=new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(Uri.parse("content://"+getPackageName()+".updates/"+installTarget),"application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);startActivity(intent);
    }
    private static boolean sameOrigin(String origin,String target) {
        try {
            URI a=URI.create(origin),b=URI.create(target);
            int ap=a.getPort()==-1?443:a.getPort(),bp=b.getPort()==-1?443:b.getPort();
            return "https".equalsIgnoreCase(b.getScheme()) && a.getHost().equalsIgnoreCase(b.getHost()) &&
                ap==bp && b.getUserInfo()==null;
        } catch(RuntimeException error) {return false;}
    }
    @Override protected void onDestroy() {if(web!=null)web.destroy();super.onDestroy();}
}
