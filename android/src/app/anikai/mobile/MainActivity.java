package app.anikai.mobile;

import android.app.*;
import android.content.*;
import android.database.Cursor;
import android.graphics.Color;
import android.media.MediaPlayer;
import android.net.Uri;
import android.os.*;
import android.provider.OpenableColumns;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import org.json.*;
import java.util.UUID;

public final class MainActivity extends Activity {
    private static final int PICK_VIDEO=101, PICK_WEB=102, INK=0xff11111d;
    private FrameLayout root, stage;
    private WebView home, guest;
    private WebChromeClient.CustomViewCallback fullscreenCallback;
    private View fullscreen;
    private ValueCallback<Uri[]> chooser;
    private VideoView video;
    private SharedPreferences files;
    private String currentId, currentTitle, currentEpisode, pendingLink, pendingOffer;
    private int resumeMs, lastPosition;
    private boolean ready, foreground, resumeAfterPause, prepared, finished;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        files = getSharedPreferences("selected", MODE_PRIVATE);
        root = new FrameLayout(this);
        root.setBackgroundColor(INK);
        root.setOnApplyWindowInsetsListener((v,i)->{
            if (Build.VERSION.SDK_INT>=30) {
                android.graphics.Insets edges=i.getInsets(WindowInsets.Type.systemBars()|
                        WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                v.setPadding(edges.left,edges.top,edges.right,edges.bottom);
            } else if (Build.VERSION.SDK_INT>=29) {
                v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),
                        i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());
            }
            return i;
        });
        setContentView(root);
        CookieManager.getInstance().setAcceptCookie(false);
        home=makePage(null);
        root.addView(home);
        receive(getIntent());
        home.loadUrl(WebSource.HOME);
        if (Build.VERSION.SDK_INT>=33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
            android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::back);
    }
    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        receive(intent);
    }
    private void receive(Intent i) {
        if (i==null || !Intent.ACTION_SEND.equals(i.getAction()) || !"text/plain".equals(i.getType())) return;
        CharSequence text=i.getCharSequenceExtra(Intent.EXTRA_TEXT);
        String link=WebSource.sharedLink(text==null?null:text.toString());
        i.removeExtra(Intent.EXTRA_TEXT);
        if (link.isEmpty()) { toast("Нужна ссылка на комнату или полный код ведущего ANI1."); return; }
        if (guest!=null || video!=null) {
            new AlertDialog.Builder(this).setTitle("Открыть приглашение?")
                .setMessage("Текущий просмотр завершится.")
                .setNegativeButton("Отмена",null)
                .setPositiveButton("Открыть",(d,w)->{
                    stopVideo(); closeRoom(); showLink(link);
                }).show();
        } else showLink(link);
    }
    private void showLink(String link) {
        if (!ready) {pendingLink=link; return;}
        pendingLink=null;
        if (link.startsWith("ANI1.")) {
            pendingOffer=link;
            home.evaluateJavascript("window.invitation('')",null);
            join(WebSource.DIRECT);
            return;
        }
        home.evaluateJavascript("window.invitation("+JSONObject.quote(link)+")",null);
    }

    private void shareAnswer(WebView v) {
        v.evaluateJavascript("document.getElementById('answer').value", result -> {
            if (v!=guest || !foreground || result==null) return;
            try {
                Object value=new JSONTokener(result).nextValue();
                if (!(value instanceof String) || !WebSource.validAnswer((String)value)) {
                    toast("Создайте новый ответ.");
                    return;
                }
                Intent send=new Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT,(String)value);
                startActivity(Intent.createChooser(send,"Отправьте ответ только ведущему"));
            } catch (RuntimeException | JSONException ex) {
                toast("Скопируйте ответ и передайте его ведущему.");
            }
        });
    }

    private WebView makePage(String link) {
        boolean isRoom=link!=null;
        WebSource source=new WebSource(getAssets(),link);
        WebView view=new WebView(this);
        view.setBackgroundColor(INK);
        view.setOverScrollMode(View.OVER_SCROLL_NEVER);
        view.setVerticalScrollBarEnabled(false);
        WebSettings settings=view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(!isRoom);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        view.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest r) {
                return source.serve(r);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (v==guest && WebSource.DIRECT.equals(link) && r.isForMainFrame()
                        && "anikai://share-answer".equals(r.getUrl().toString())) {
                    if (r.hasGesture()) shareAnswer(v);
                    return true;
                }
                if (isRoom && v == guest && r.isForMainFrame() && "anikai://leave".equals(r.getUrl().toString())) {
                    closeRoom();
                    return true;
                }
                if (r.isForMainFrame() && !isRoom && v==home && guest==null && video==null &&
                    "anikai".equals(r.getUrl().getScheme())) action(r.getUrl());
                return true;
            }
            @Override public void onPageFinished(WebView v,String url) {
                if (v==guest) {
                    if (WebSource.DIRECT.equals(link) && WebSource.DIRECT.equals(url)) {
                        String code=pendingOffer;
                        pendingOffer=null;
                        v.evaluateJavascript("(()=>{const b=document.getElementById('shareAnswer');"+
                            "b.hidden=false;b.onclick=()=>{location.href='anikai://share-answer'};"+
                            (code==null?"":"document.getElementById('pairInput').value="+JSONObject.quote(code)+";"+
                            "document.getElementById('directStatus').textContent='Код вставлен. Если вы доверяете ведущему, нажмите «Создать ответ».';")+
                            "})()",null);
                    }
                    v.evaluateJavascript("(function(){const back=()=>{location.href='anikai://leave'};"+
                        "for(const id of ['leave','cancel'])document.getElementById(id).addEventListener('click',back);"+
                        "const b=document.createElement('button');b.textContent='Назад';b.onclick=back;"+
                        "document.querySelector('header').replaceChild(b,document.querySelector('header img'));})()",null);
                }
                if (v==home && !ready) {
                    ready=true;
                    if (pendingLink!=null) showLink(pendingLink);
                }
            }
        });
        view.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest r) { r.deny(); }
            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> result,
                    FileChooserParams params) {
                if(chooser!=null) chooser.onReceiveValue(null);
                chooser=result;
                selectDocument(isRoom?"video/*":"*/*", PICK_WEB);
                return true;
            }
            @Override public void onShowCustomView(View content, CustomViewCallback callback) {
                if (fullscreen!=null) {callback.onCustomViewHidden();return;}
                fullscreen=content;fullscreenCallback=callback;
                root.addView(content, new FrameLayout.LayoutParams(-1,-1));
                immersive(true);
            }
            @Override public void onHideCustomView() { exitScreen(); }
        });
        return view;
    }
    private void immersive(boolean enabled) {
        if (Build.VERSION.SDK_INT>=30) {
            WindowInsetsController c=getWindow().getInsetsController();
            if(c==null)return;
            if(enabled) {
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                c.hide(WindowInsets.Type.systemBars());
            } else c.show(WindowInsets.Type.systemBars());
        } else {
            getWindow().getDecorView().setSystemUiVisibility(enabled?
                View.SYSTEM_UI_FLAG_FULLSCREEN|View.SYSTEM_UI_FLAG_HIDE_NAVIGATION|View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY:0);
        }
    }
    private void exitScreen() {
        if(fullscreen==null)return;
        root.removeView(fullscreen);
        fullscreen=null;
        fullscreenCallback.onCustomViewHidden();
        fullscreenCallback=null;
        immersive(false);
    }
    private void join(String link) {
        if (!WebSource.DIRECT.equals(link) && !WebSource.validInvite(link)) { toast("Проверьте ссылку из ANIKAI."); return; }
        home.setVisibility(View.GONE);
        guest=makePage(link);
        root.addView(guest);
        guest.setKeepScreenOn(true);
        guest.loadUrl(link);
    }
    private void closeRoom() {
        if(guest==null)return;
        pendingOffer=null;
        exitScreen();
        WebView old=guest;
        guest=null;
        old.evaluateJavascript("if(typeof leave==='function')leave()",null);
        root.removeView(old);
        root.postDelayed(old::destroy,500);
        home.setVisibility(View.VISIBLE);
    }
    private void action(Uri u) {
        String op=u.getHost();
        if("direct".equals(op)) { join(WebSource.DIRECT);return; }
        if("join".equals(op)) {
            String link=u.getQueryParameter("link");
            if(WebSource.validInvite(link))join(link);else toast("Проверьте ссылку из ANIKAI.");
            return;
        }
        if("exit".equals(op)) { finish();return; }
        if("voice".equals(op)) {
            String site=u.getQueryParameter("site"), path=u.getQueryParameter("path");
            String base="AniDub".equals(site)?"https://anidub.com/":"AniStar".equals(site)?"https://anistar.org/":null;
            if(base==null || path==null || !path.matches("[1-9][0-9]{0,7}-[a-zA-Z0-9_-]{1,260}\\.html"))return;
            try {startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(base+path)).addCategory(Intent.CATEGORY_BROWSABLE));}
            catch(ActivityNotFoundException e){toast("Не удалось открыть браузер.");}
            return;
        }
        String id=u.getQueryParameter("id");
        if("forget".equals(op) && id!=null && id.matches("file-[a-f0-9-]{36}")) {
            String ref=files.getString(id,null);
            files.edit().remove(id).remove("audio:"+id).apply();
            if (ref!=null && !files.getAll().containsValue(ref)) {
                try { getContentResolver().releasePersistableUriPermission(Uri.parse(ref),1); }
                catch (RuntimeException ignored) {}
            }
            return;
        }
        String title=u.getQueryParameter("title");
        currentTitle=title==null ? "" : title.substring(0,Math.min(title.length(),180));
        currentEpisode=u.getQueryParameter("ep");
        if(currentEpisode==null||!currentEpisode.matches("[0-9]{1,6}(\\.[0-9]{1,3})?")) currentEpisode="1";
        currentId=id!=null && id.matches("(file-[a-f0-9-]{36}|al-[0-9]{1,9})") ? id : null;
        try { resumeMs=Math.max(0,Integer.parseInt(u.getQueryParameter("ms"))); }
        catch (NumberFormatException e) {resumeMs=0;}
        if("video".equals(op)) {
            if(currentId!=null && currentId.startsWith("file-")) {
                String ref=files.getString(currentId,null);
                if(ref!=null && canRead(Uri.parse(ref))) {startVideo(Uri.parse(ref));return;}
            }
            selectDocument("video/*",PICK_VIDEO);
        } else if ("watch".equals(op) && currentId!=null && currentId.startsWith("al-")) {
            String raw=u.getQueryParameter("url");
            if(raw==null || raw.length()>4096)return;
            Uri hls=Uri.parse(raw);
            String host=hls.getHost(), streamPath=hls.getPath();
            if ("https".equals(hls.getScheme()) && host!=null &&
                host.matches("([a-zA-Z0-9-]+\\.)*(libria\\.fun|aniliberty\\.top|anilibria\\.tv)") &&
                host.equals(hls.getEncodedAuthority()) && !raw.contains("\\") && streamPath!=null && streamPath.endsWith(".m3u8")) {
                startVideo(hls);
            } else toast("Этот источник пока не поддерживается.");
        }
    }
    private boolean canRead(Uri ref) {
        return checkUriPermission(ref,android.os.Process.myPid(),android.os.Process.myUid(),
            Intent.FLAG_GRANT_READ_URI_PERMISSION)==android.content.pm.PackageManager.PERMISSION_GRANTED;
    }
    private void selectDocument(String type,int code) {
        Intent pick=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType(type)
            .addCategory(Intent.CATEGORY_OPENABLE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {startActivityForResult(pick,code);}
        catch(ActivityNotFoundException e) {
            toast("Не удалось открыть приложение «Файлы».");
            if(chooser!=null){chooser.onReceiveValue(null);chooser=null;}
        }
    }
    @Override protected void onActivityResult(int request,int result,Intent data) {
        super.onActivityResult(request,result,data);
        Uri uri=result==RESULT_OK && data!=null ? data.getData() : null;
        if(uri!=null && !"content".equals(uri.getScheme()))uri=null;
        if(request==PICK_WEB && chooser!=null) {
            chooser.onReceiveValue(uri==null ? null : new Uri[]{uri});
            chooser=null;
        } else if(request==PICK_VIDEO && uri!=null) {
            if(currentId==null || !currentId.startsWith("file-")) {
                for (java.util.Map.Entry<String,?> entry:files.getAll().entrySet()) {
                    if(uri.toString().equals(entry.getValue())) {currentId=entry.getKey();break;}
                }
                if(currentId==null || !currentId.startsWith("file-")) currentId="file-"+UUID.randomUUID();
            }
            if(currentTitle.isEmpty()) {
                currentTitle="Видео с телефона";
                try(Cursor c=getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)) {
                    if(c!=null && c.moveToFirst() && c.getString(0)!=null)currentTitle=c.getString(0);
                }catch(RuntimeException ignored){}
            }
            try{
                getContentResolver().takePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION);
                files.edit().putString(currentId,uri.toString()).apply();
            }catch(RuntimeException e) { toast("При следующем просмотре снова выберите файл."); }
            startVideo(uri);
        }
    }
    private int dp(int value) {return (int)(value*getResources().getDisplayMetrics().density+.5f);}
    private static final float[] RATES={0.75f,1f,1.25f,1.5f,1.75f,2f};
    private static final String[] RATE_LABELS={"0,75×","1×","1,25×","1,5×","1,75×","2×"};
    private void speedControl(MediaPlayer mp,VideoView player,Button button) {
        SharedPreferences prefs=getSharedPreferences("playback",MODE_PRIVATE);
        int saved=prefs.getInt("speed",1);
        int[] selected={1};
        java.util.function.IntConsumer apply=(index)->{
            if(video!=player || !prepared || !foreground)return;
            try {
                boolean playing=mp.isPlaying();
                // MediaPlayer starts playback on a non-zero speed change.
                try {
                    mp.setPlaybackParams(mp.getPlaybackParams().setSpeed(RATES[index]));
                } finally {
                    if(!playing && mp.isPlaying())mp.pause();
                }
                selected[0]=index;
                button.setText(RATE_LABELS[index]);
                prefs.edit().putInt("speed",index).apply();
            } catch(RuntimeException e) {
                toast("Плеер не поддерживает эту скорость.");
            }
        };
        if(saved>=0 && saved<RATES.length && saved!=1)apply.accept(saved);
        button.setEnabled(true);
        button.setOnClickListener(v->{
            if(video!=player || !prepared)return;
            new AlertDialog.Builder(this).setTitle("Скорость воспроизведения")
                .setSingleChoiceItems(RATE_LABELS,selected[0],(dialog,index)->{
                    dialog.dismiss();
                    apply.accept(index);
                }).setNegativeButton("Отмена",null).show();
        });
    }
    private void startVideo(Uri uri) {
        lastPosition=resumeMs; prepared=false; finished=false;
        stage=new FrameLayout(this);
        stage.setBackgroundColor(Color.BLACK);
        video=new VideoView(this);
        final VideoView player=video;
        stage.addView(video,new FrameLayout.LayoutParams(-1,-1,Gravity.CENTER));
        TextView top=new TextView(this);
        top.setText("  ‹   "+currentTitle+"   ·   "+currentEpisode);
        top.setTextColor(Color.WHITE);top.setTextSize(17);top.setGravity(Gravity.CENTER_VERTICAL);
        top.setSingleLine(true);top.setPadding(dp(12),0,dp(16),0);
        top.setBackgroundColor(0x70000000);top.setOnClickListener(v->stopVideo());
        LinearLayout bar=new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(0xe0121220);
        bar.addView(top,new LinearLayout.LayoutParams(0,dp(54),1f));
        top.setBackgroundColor(Color.TRANSPARENT);
        Button speed=new Button(this);
        speed.setText("1×");
        speed.setEnabled(false);
        speed.setContentDescription("Скорость воспроизведения");
        bar.addView(speed,new LinearLayout.LayoutParams(-2,dp(48)));
        stage.addView(bar,new FrameLayout.LayoutParams(-1,dp(54),Gravity.TOP));
        Runnable hideBar=()->{
            if(player==video && player.isPlaying() && stage.getWidth()>stage.getHeight())
                bar.setVisibility(View.GONE);
        };
        Runnable reveal=()->{
            bar.removeCallbacks(hideBar);
            bar.setVisibility(View.VISIBLE);
            bar.postDelayed(hideBar,4000);
        };
        stage.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
            if((r-l)!=(or-ol) || (b-t)!=(ob-ot))reveal.run();
        });
        Button audio=new Button(this);
        audio.setText("Озвучка");
        audio.setContentDescription("Выбрать аудиодорожку");
        audio.setVisibility(View.GONE);
        bar.addView(audio,new LinearLayout.LayoutParams(-2,dp(48)));
        TextView jump=new TextView(this);
        jump.setPadding(dp(18),dp(10),dp(18),dp(10));
        jump.setTextSize(18);
        jump.setTextColor(Color.WHITE);
        jump.setBackgroundColor(0xe0302844);
        jump.setVisibility(View.GONE);
        stage.addView(jump,new FrameLayout.LayoutParams(-2,-2,Gravity.CENTER));
        Runnable hideJump=()->jump.setVisibility(View.GONE);
        GestureDetector taps=new GestureDetector(this,new GestureDetector.SimpleOnGestureListener(){
            @Override public boolean onDown(MotionEvent e){return true;}
            @Override public boolean onDoubleTap(MotionEvent e) {
                if(video!=player || !prepared || player.getDuration()<=0)return false;
                float side=e.getX()/Math.max(1,player.getWidth());
                if(side>0.38f && side<0.62f)return false;
                int delta=side<0.5f ? -10000 : 10000;
                int target=Math.max(0,Math.min(player.getDuration()-1,player.getCurrentPosition()+delta));
                player.seekTo(target);
                jump.setText(delta>0 ? "+10 с" : "−10 с");
                jump.setVisibility(View.VISIBLE);
                jump.removeCallbacks(hideJump);
                jump.postDelayed(hideJump,720);
                return true;
            }
        });
        root.addView(stage);
        home.setVisibility(View.GONE);
        video.setKeepScreenOn(true);
        immersive(true);
        MediaController controls=new MediaController(this);
        controls.setAnchorView(video); video.setMediaController(controls);
        video.setOnPreparedListener(mp->{
            if(player!=video)return;
            prepared=true;
            // On some devices the complete track list arrives after onPrepared.
            // Query again when the stream has started and on changes to metadata.
            final boolean[] restored={false};
            Runnable refresh=()->{
                if(video==player && prepared)
                    discoverTracks(mp,player,audio,uri,restored);
            };
            player.post(refresh);
            player.postDelayed(refresh,1000);
            player.postDelayed(refresh,4000);
            if(resumeMs>0 && resumeMs<mp.getDuration()-3000)video.seekTo(resumeMs);
            mp.setOnInfoListener((p,what,extra)->{
                if(what==MediaPlayer.MEDIA_INFO_METADATA_UPDATE || what==MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START)
                    player.post(refresh);
                if(what==MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START && video==player) {
                    reveal.run();
                }
                return false;
            });
            if(foreground)video.start();
            speedControl(mp,player,speed);
            savePosition();
            player.postDelayed(tick,4000);
        });
        video.setOnCompletionListener(mp->{if(video==player){finished=true;stopVideo();}});
        video.setOnErrorListener((mp,what,extra)->{
            if(video==player){stopVideo();toast("Не удалось открыть видео. Проверьте сеть, качество или формат файла.");}
            return true;
        });
        player.setOnTouchListener((v,e)->{
            taps.onTouchEvent(e);
            if(e.getAction()==MotionEvent.ACTION_UP)reveal.run();
            return false;
        });
        try {video.setVideoURI(uri);}
        catch(RuntimeException e) {stopVideo();toast("Нет доступа к видео.");}
    }
    private static String audioLabel(android.media.MediaFormat f, String lang, int number) {
        String label="Дорожка "+number;
        if(f!=null) {
            for(String key:new String[]{"title","label","handler-name"})try {
                String value=f.containsKey(key)?f.getString(key):null;
                if(value!=null&&!value.trim().isEmpty()){label=value.trim();break;}
            }catch(RuntimeException ignored){}
            if(lang==null)try{lang=f.getString(android.media.MediaFormat.KEY_LANGUAGE);}catch(RuntimeException ignored){}
        }
        return label+(lang==null||lang.isEmpty()||"und".equals(lang)?"":" · "+lang);
    }
    private void discoverTracks(MediaPlayer mp,VideoView player,Button button,Uri uri,boolean[] restored) {
        final java.util.ArrayList<Integer> indices=new java.util.ArrayList<>();
        final java.util.ArrayList<String> labels=new java.util.ArrayList<>();
        try {
            MediaPlayer.TrackInfo[] tracks=mp.getTrackInfo();
            for(int n=0;n<tracks.length;n++) {
                MediaPlayer.TrackInfo track=tracks[n];
                if(track==null || track.getTrackType()!=MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_AUDIO)continue;
                indices.add(n);
                android.media.MediaFormat format=null;
                String lang=null;
                try {lang=track.getLanguage();} catch(RuntimeException ignored){}
                try {format=track.getFormat();} catch(RuntimeException ignored){}
                labels.add(audioLabel(format,lang,indices.size()));
            }
        } catch(RuntimeException e) {android.util.Log.w("AnikaiAudio","Track list pending: "+e.getClass().getSimpleName());}
        android.util.Log.d("AnikaiAudio","Player audio tracks: "+indices.size());
        if(indices.size()>1) {
            bindTracks(mp,player,button,restored,indices,labels);
            return;
        }
        if(!"content".equals(uri.getScheme()) || button.getTag()!=null)return;
        // The local container may expose in-band tracks before VideoView does.
        // Never open a second network stream or block the main thread.
        button.setTag(Boolean.TRUE);
        new Thread(()->{
            android.media.MediaExtractor extractor=new android.media.MediaExtractor();
            java.util.ArrayList<Integer> ids=new java.util.ArrayList<>();
            java.util.ArrayList<String> names=new java.util.ArrayList<>();
            try {
                extractor.setDataSource(this,uri,null);
                for(int n=0;n<extractor.getTrackCount();n++) {
                    android.media.MediaFormat f=extractor.getTrackFormat(n);
                    String type=f.getString(android.media.MediaFormat.KEY_MIME);
                    if(type!=null&&type.startsWith("audio/")){
                        ids.add(n);
                        names.add(audioLabel(f,null,ids.size()));
                    }
                }
                android.util.Log.d("AnikaiAudio","Container audio tracks: "+ids.size());
                if(ids.size()>1)runOnUiThread(()->{
                    if(video==player && prepared && button.getVisibility()!=View.VISIBLE)
                        bindTracks(mp,player,button,restored,ids,names);
                });
            }catch(Exception e){android.util.Log.w("AnikaiAudio","Track metadata unavailable: "+e.getClass().getSimpleName());}
            finally{extractor.release();}
        },"ANIKAI-audio-metadata").start();
    }
    private void bindTracks(MediaPlayer mp,VideoView player,Button button,boolean[] restored,
                            java.util.ArrayList<Integer> indices,java.util.ArrayList<String> labels) {
        final String key="audio:"+currentId;
        if(!restored[0]) {
            restored[0]=true;
            String saved=files.getString(key,null);
            int choice=saved==null?-1:labels.indexOf(saved);
            if(choice>=0 && labels.lastIndexOf(saved)==choice)try{mp.selectTrack(indices.get(choice));}
            catch(RuntimeException ignored){}
        }
        button.setVisibility(View.VISIBLE);
        button.bringToFront();
        button.setOnClickListener(v->{
            if(video!=player||!prepared)return;
            int current=-1;
            try {current=indices.indexOf(mp.getSelectedTrack(MediaPlayer.TrackInfo.MEDIA_TRACK_TYPE_AUDIO));}
            catch(RuntimeException ignored){}
            android.util.Log.d("AnikaiAudio","Selected audio position: "+current);
            new AlertDialog.Builder(this).setTitle("Озвучка / аудиодорожка")
                .setSingleChoiceItems(labels.toArray(new String[0]),current,(d,w)->{
                    d.dismiss();
                    if(video!=player||!prepared)return;
                    try {
                        mp.selectTrack(indices.get(w));
                        files.edit().putString(key,labels.get(w)).apply();
                    }catch(RuntimeException e){toast("Не удалось переключить дорожку.");}
                }).setNegativeButton("Отмена",null).show();
        });
    }
    private final Runnable tick=new Runnable() {
        @Override public void run(){
            if(video!=null && prepared){savePosition();video.postDelayed(this,4000);}
        }
    };
    private void savePosition() {
        if(video==null || !prepared || currentId==null)return;
        int pos=video.getCurrentPosition();
        if(pos>=0)lastPosition=pos;
        try{
            JSONObject row=new JSONObject().put("id",currentId).put("title",currentTitle)
                .put("ep",currentEpisode).put("ms",finished ? 0 : lastPosition)
                .put("duration",video.getDuration()).put("finished",finished);
            home.evaluateJavascript("window.progress("+row.toString()+")",null);
        }catch(JSONException ignored){}
    }
    private void stopVideo(){
        if(video==null)return;
        savePosition();
        video.removeCallbacks(tick);
        VideoView old=video;
        video=null; prepared=false;resumeAfterPause=false;
        old.stopPlayback();
        root.removeView(stage);stage=null;
        home.setVisibility(View.VISIBLE);
        immersive(false);
    }
    private void toast(String message) {Toast.makeText(this,message,Toast.LENGTH_LONG).show();}
    private void back() {
        if(fullscreen!=null)exitScreen();
        else if(video!=null)stopVideo();
        else if(guest!=null)closeRoom();
        else if(ready)home.evaluateJavascript("window.backPressed()",null);
        else finish();
    }
    @Override public void onBackPressed(){back();}
    @Override protected void onPause(){
        foreground=false;
        if(video!=null){resumeAfterPause=video.isPlaying() || !prepared;savePosition();video.pause();}
        if(guest!=null){guest.evaluateJavascript("window.roomPlayer?.suspend()",null);guest.onPause();}
        super.onPause();
    }
    @Override protected void onResume(){
        super.onResume();foreground=true;
        if(video!=null && resumeAfterPause){video.start();resumeAfterPause=false;}
        if(guest!=null){guest.onResume();guest.evaluateJavascript("window.roomPlayer?.resume()",null);}
    }
    @Override protected void onDestroy(){
        stopVideo();
        if(chooser!=null)chooser.onReceiveValue(null);
        if(guest!=null)guest.destroy();
        home.destroy();super.onDestroy();
    }
}
