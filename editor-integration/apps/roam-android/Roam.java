package studio.oakstage.roam;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.net.Uri;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Bundle;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

public final class Roam extends Activity implements SensorEventListener {
    private SensorManager sensors;
    private WebView browser;
    private WebMessagePort channel;
    private boolean allowed, active, pending, foreground;
    private String origin;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        sensors = getSystemService(SensorManager.class);
        open(getIntent());
    }

    @Override public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (intent.getData() != null) open(intent);
    }

    private void open(Intent intent) {
        Uri data = intent.getData();
        if (data != null && "oakroam".equals(data.getScheme()) && "connect".equals(data.getHost())) {
            join(data.getQueryParameter("url"));
        } else home("正在查找同一 Wi-Fi 的导演台，也可以粘贴配对链接。");
    }

    private NsdManager.DiscoveryListener listener;
    private String library;
    private boolean auto = true;
    private LinearLayout choices;
    private final java.util.Map<String, String> hosts = new java.util.LinkedHashMap<>();
    private final java.util.ArrayDeque<NsdServiceInfo> queue = new java.util.ArrayDeque<>();
    private boolean resolving;

    private void stopDiscovery(){
        if(listener!=null){
            try{getSystemService(NsdManager.class).stopServiceDiscovery(listener);}catch(IllegalArgumentException ignored){}
            listener=null;
        }
        queue.clear();
    }

    private void resolveNext(){
        if(listener==null || resolving || queue.isEmpty()) return;
        resolving=true;
        NsdManager.DiscoveryListener source=listener;
        getSystemService(NsdManager.class).resolveService(queue.remove(),new NsdManager.ResolveListener(){
            @Override public void onResolveFailed(NsdServiceInfo item,int e){
                runOnUiThread(()->{ resolving=false;resolveNext(); });
            }
            @Override public void onServiceResolved(NsdServiceInfo item){
                runOnUiThread(()->{
                    resolving=false;
                    byte[] raw=item.getAttributes().get("ip");
                    if(listener==source && item.getPort()==3003 && raw!=null){
                        String ip=new String(raw,java.nio.charset.StandardCharsets.US_ASCII);
                        if(ip.matches("[0-9.]{7,15}")){
                            String address="http://"+ip+":3003/projects";
                            if(validLink(address,true)){
                                hosts.put(item.getServiceName(),address);
                                drawChoices();
                                choices.postDelayed(()->{
                                    if(!auto||listener!=source||!foreground||browser!=null)return;
                                    String last=getPreferences(0).getString("last","");
                                    if(hosts.containsValue(last)) library(last);
                                    else if(hosts.size()==1)library(hosts.values().iterator().next());
                                },700);
                            }
                        }
                    }
                    resolveNext();
                });
            }
        });
    }

    private void drawChoices(){
        choices.removeAllViews();
        hosts.forEach((name,url)->{
            Button b=new Button(this);
            b.setText(name);
            b.setOnClickListener(v->library(url));
            choices.addView(b,-1,-2);
        });
    }
    private void discover(){
        if(choices==null||listener!=null||browser!=null)return;
        hosts.clear();
        drawChoices();
        listener=new NsdManager.DiscoveryListener(){
            public void onDiscoveryStarted(String t){}
            public void onDiscoveryStopped(String t){}
            public void onStartDiscoveryFailed(String t,int e){runOnUiThread(()->{if(listener==this)listener=null;});}
            public void onStopDiscoveryFailed(String t,int e){}
            public void onServiceLost(NsdServiceInfo info){runOnUiThread(()->{
                if(listener==this){hosts.remove(info.getServiceName());drawChoices();}
            });}
            public void onServiceFound(NsdServiceInfo info){runOnUiThread(()->{
                if(listener==this){queue.add(info);resolveNext();}
            });}
        };
        getSystemService(NsdManager.class).discoverServices("_oakroam._tcp.",NsdManager.PROTOCOL_DNS_SD,listener);
    }

    private void library(String address){
        if(!validLink(address,true))return;
        auto=false;
        stopDiscovery();
        close();
        library=address;
        getPreferences(0).edit().putString("last",address).apply();
        browser=new WebView(this);
        browser.setBackgroundColor(0xff101113);
        browser.getSettings().setJavaScriptEnabled(true);
        browser.getSettings().setDomStorageEnabled(true);
        browser.getSettings().setAllowFileAccess(false);
        browser.getSettings().setAllowContentAccess(false);
        browser.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){
                if(w!=browser||!r.isForMainFrame())return true;
                Uri url=r.getUrl();
                if(address.equals(url.toString()))return false;
                if(Uri.parse(address).getHost().equals(url.getHost())){
                    if("/leave".equals(url.getPath()))home("选择电脑，或粘贴配对链接");
                    else if(validLink(url.toString(),false))join(url.toString());
                }
                return true;
            }
            @Override public void onReceivedError(WebView w,WebResourceRequest r,android.webkit.WebResourceError err){
                if(w==browser&&r.isForMainFrame())home("未连接，请检查同一 Wi-Fi 或重新选择电脑");
            }
        });
        setContentView(browser);
        browser.loadUrl(address);
    }
    private void leave(){
        if(library!=null)library(library);
        else home("已断开，可以重新扫码");
    }
    @Override public void onBackPressed(){
        if(browser==null){super.onBackPressed();return;}
        if(origin!=null)leave();
        else home("选择电脑，或粘贴配对链接");
    }
    private void home(String tip) {
        library=null;
        stopDiscovery();
        close();
        LinearLayout panel = new LinearLayout(this);
        panel.setGravity(Gravity.CENTER);
        panel.setOrientation(LinearLayout.VERTICAL);
        int pad = (int)(24 * getResources().getDisplayMetrics().density);
        panel.setPadding(pad, pad, pad, pad);
        TextView title = new TextView(this);
        title.setText("栎庭漫游");
        title.setTextSize(26);
        panel.addView(title);
        TextView help = new TextView(this);
        help.setText(tip);
        help.setTextSize(16);
        help.setPadding(0, pad, 0, pad);
        panel.addView(help);
        choices=new LinearLayout(this);
        choices.setOrientation(LinearLayout.VERTICAL);
        panel.addView(choices,-1,-2);
        String last=getPreferences(0).getString("last","");
        if(validLink(last,true)){
            Button previous=new Button(this);
            previous.setText("连接上次的电脑");
            previous.setOnClickListener(v->library(last));
            panel.addView(previous,-1,-2);
        }
        EditText field = new EditText(this);
        field.setSingleLine(true);
        field.setHint("配对链接");
        panel.addView(field, -1, -2);
        Button launch = new Button(this);
        launch.setText("连接");
        launch.setOnClickListener(v -> join(field.getText().toString().trim()));
        panel.addView(launch,-1,-2);
        android.widget.ScrollView scroll=new android.widget.ScrollView(this);
        scroll.setFillViewport(true);
        scroll.addView(panel);
        setContentView(scroll);
        if(foreground)discover();
    }

    private boolean validLink(String link,boolean catalog) {
        if (link == null || !link.matches("https?://(10[.][0-9]{1,3}|192[.]168|172[.](1[6-9]|2[0-9]|3[01]))[.][0-9]{1,3}[.][0-9]{1,3}:"+(catalog?"3003/projects":"[0-9]{4,5}/join/[A-Za-z0-9_-]{32}"))) {
            return false;
        }
        Uri target = Uri.parse(link);
        for (String field: target.getHost().split("[.]")) {
            int n = Integer.parseInt(field);
            if (n > 255 || !field.equals(Integer.toString(n))) {
                return false;
            }
        }
        return target.getPort()>=1024 && target.getPort()<=65535;
    }
    private void join(String link) {
        if(validLink(link,true)){library(link);return;}
        if(!validLink(link,false)){
            home("请使用导演台新生成的局域网配对链接");
            return;
        }
        Uri target=Uri.parse(link);
        stopDiscovery();
        close();
        origin = target.getScheme() + "://" + target.getAuthority();
        browser = new WebView(this);
        browser.setBackgroundColor(0xff09090b);
        browser.getSettings().setJavaScriptEnabled(true);
        browser.getSettings().setDomStorageEnabled(true);
        browser.getSettings().setAllowFileAccess(false);
        browser.getSettings().setAllowContentAccess(false);
        browser.getSettings().setMediaPlaybackRequiresUserGesture(false);
        browser.getSettings().setUserAgentString(browser.getSettings().getUserAgentString()+" OakRoamAndroid/1");
        browser.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest req) {
                String url = req.getUrl().toString();
                return !req.isForMainFrame() || !(url.equals(link) || url.equals(origin+"/phone"));
            }
            @Override public void onPageFinished(WebView w, String url) {
                if (w != browser || !url.equals(origin+"/phone")) return;
                stop();
                if (channel != null) channel.close();
                WebMessagePort[] pair = w.createWebMessageChannel();
                channel = pair[0];
                channel.setWebMessageCallback(new WebMessagePort.WebMessageCallback(){
                    @Override public void onMessage(WebMessagePort port, WebMessage msg) {
                        if (channel != port || !foreground || !url.equals(w.getUrl())) return;
                        String cmd = msg.getData();
                        if ("exit".equals(cmd)){leave();return;}
                        if ("stop".equals(cmd)) stop();
                        if ("pulse".equals(cmd)) w.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
                        if ("start".equals(cmd)) {
                            if (allowed) start();
                            else new AlertDialog.Builder(Roam.this).setTitle("使用陀螺仪调整视角？")
                                .setMessage("仅在本次漫游开启时向当前配对页面提供手机转动数据。")
                                .setPositiveButton("允许",(d,i)->{if(w == browser){allowed=true;start();}})
                                .setNegativeButton("取消",(d,i)->unavailable()).setOnCancelListener(d->unavailable()).show();
                        }
                    }
                });
                // Transfer to the paired top-level origin only. No Java interface in subframes.
                w.evaluateJavascript("window.addEventListener('message',function receive(e){if(e.data==='oak-ready' && e.ports.length){window.oakMotionPort=e.ports[0];window.removeEventListener('message',receive)}})",
                    result->{if (w==browser && channel==pair[0]) w.postWebMessage(new WebMessage("oak-ready",new WebMessagePort[]{pair[1]}),Uri.parse(origin));});
            }
            @Override public void onReceivedHttpError(WebView w, WebResourceRequest r, WebResourceResponse response) {
                if (r.isForMainFrame() && w==browser) home("配对已失效，请重新生成二维码");
            }
        });
        setContentView(browser);
        browser.loadUrl(link);
    }

    private void unavailable(){
        if(browser!=null)browser.evaluateJavascript("window.dispatchEvent(new Event('oakUnavailable'))",null);
    }
    private void start(){
        if (!foreground || active) return;
        Sensor gyro = sensors.getDefaultSensor(Sensor.TYPE_GYROSCOPE);
        active = gyro != null && sensors.registerListener(this,gyro,16667);
        if(!active) unavailable();
    }
    private void stop(){
        sensors.unregisterListener(this);
        active = pending = false;
    }
    private void close(){
        stop();
        origin=null;
        allowed = false;
        if(channel != null) {channel.close();channel=null;}
        if(browser != null){browser.stopLoading();browser.destroy();browser=null;}
    }
    @Override public void onAccuracyChanged(Sensor sensor,int accuracy){}
    @Override public void onSensorChanged(SensorEvent event) {
        if (!active || pending || browser==null) return;
        pending=true;
        browser.evaluateJavascript("window.dispatchEvent(new CustomEvent('oakRate',{detail:["+
            Math.toDegrees(event.values[0])+","+Math.toDegrees(event.values[1])+","+
            event.timestamp/1.0e9+"]}))",ignored->pending=false);
    }
    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if(focus)getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN |
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }
    @Override public void onResume(){super.onResume();foreground=true;discover();}
    @Override public void onPause(){foreground=false;stopDiscovery();stop();super.onPause();}
    @Override public void onDestroy(){close();super.onDestroy();}
}
