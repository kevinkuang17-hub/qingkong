package com.qingkong.live;
import android.app.*;
import android.security.keystore.*;
import java.security.KeyStore;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import android.os.*;
import android.view.*;
import android.widget.*;
import android.net.Uri;
import android.graphics.drawable.GradientDrawable;
import android.text.*;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public class TV extends Activity {
 final Handler ui=new Handler(Looper.getMainLooper());
 final ExecutorService net=Executors.newSingleThreadExecutor();
 volatile String cookie="";
 String current="",title="",filter="";
 boolean visible,busy,offline,reconnecting;
 String lastVersion="";
 int accountRevision,notified;
 int retry,generation;
 TextView status;
 Button account,quality;
 int preferred=0;
 VideoView player;
 ListView list;
 JSONArray channels=new JSONArray();
 final ArrayList<JSONObject> shown=new ArrayList<>();
 final int lime=0xffb2f57c,white=0xfff1f6ff,navy=0xff101927;
 int dp(int i){return Math.round(i*getResources().getDisplayMetrics().density);}
 TextView label(String name,int size,int color){
  TextView t=new TextView(this);t.setText(name);t.setTextSize(size);t.setTextColor(color);t.setGravity(Gravity.CENTER_VERTICAL);t.setPadding(dp(12),dp(6),dp(12),dp(6));return t;
 }
 Button button(String text){
  Button b=new Button(this);b.setText(text);b.setTextColor(lime);b.setTextSize(14);b.setBackgroundColor(navy);return b;
 }
 // Bind the saved cookie to this installation and its HTTPS service.
 static final String SESSION="qingkong.viewer";
 SecretKey sessionKey(boolean create)throws Exception{
  KeyStore store=KeyStore.getInstance("AndroidKeyStore");
  store.load(null);
  if(store.containsAlias(SESSION))return (SecretKey)store.getKey(SESSION,null);
  if(!create)throw new IOException();
  KeyGenerator generator=KeyGenerator.getInstance("AES","AndroidKeyStore");
  generator.init(new KeyGenParameterSpec.Builder(SESSION,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
  return generator.generateKey();
 }
 void restoreSession(){
  File file=new File(getNoBackupFilesDir(),SESSION);
  try(DataInputStream in=new DataInputStream(new android.util.AtomicFile(file).openRead())){
   byte[] iv=new byte[12],encrypted=new byte["__Host-qk=".length()+64+16];
   in.readFully(iv);in.readFully(encrypted);
   Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
   cipher.init(Cipher.DECRYPT_MODE,sessionKey(false),new GCMParameterSpec(128,iv));
   cipher.updateAAD(Site.URL.getBytes("UTF-8"));
   String value=new String(cipher.doFinal(encrypted),"UTF-8");
   if(value.matches("__Host-qk=[0-9a-f]{64}"))cookie=value;
  }catch(Exception ignored){}
 }
 void saveSession(String value){
  cookie=value.matches("__Host-qk=[0-9a-f]{64}")?value:"";
  File file=new File(getNoBackupFilesDir(),SESSION);
  if(cookie.isEmpty()){new android.util.AtomicFile(file).delete();return;}
  android.util.AtomicFile target=new android.util.AtomicFile(file);
  FileOutputStream out=null;
  try{
   Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
   cipher.init(Cipher.ENCRYPT_MODE,sessionKey(true));
   cipher.updateAAD(Site.URL.getBytes("UTF-8"));
   byte[] encrypted=cipher.doFinal(cookie.getBytes("UTF-8"));
   out=target.startWrite();out.write(cipher.getIV());out.write(encrypted);target.finishWrite(out);
  }catch(Exception e){
   if(out!=null)target.failWrite(out);
   ui.post(()->Toast.makeText(this,"设备无法保存登录，下次启动需重新登录",Toast.LENGTH_LONG).show());
  }
 }
 public void onCreate(Bundle b){
  super.onCreate(b);
  net.execute(this::restoreSession);
  LinearLayout root=new LinearLayout(this);root.setOrientation(1);root.setBackgroundColor(0xff0b1018);
  root.setOnApplyWindowInsetsListener((v,i)->{v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());return i;});
  setContentView(root);
  LinearLayout bar=new LinearLayout(this);bar.setGravity(Gravity.CENTER_VERTICAL);
  ImageView logo=new ImageView(this);logo.setImageResource(getApplicationInfo().icon);
  LinearLayout.LayoutParams logoSize=new LinearLayout.LayoutParams(dp(34),dp(34));logoSize.leftMargin=dp(12);bar.addView(logo,logoSize);
  bar.addView(label("晴空电视",20,white),new LinearLayout.LayoutParams(0,-2,1));
  Button refresh=button("刷新");refresh.setOnClickListener(v->fetch());bar.addView(refresh);
  account=button("登录");account.setEnabled(false);net.execute(()->ui.post(()->{account.setText(cookie.isEmpty()?"登录":"退出");account.setEnabled(true);fetch();}));account.setOnClickListener(v->auth());bar.addView(account);root.addView(bar);
  FrameLayout frame=new FrameLayout(this);frame.setBackgroundColor(0xff060b12);
  player=new VideoView(this);frame.addView(player,new FrameLayout.LayoutParams(-1,-1,Gravity.CENTER));
  root.addView(frame,new LinearLayout.LayoutParams(-1,0,0.40f));
  player.setMediaController(new MediaController(this));
  status=label("正在同步频道…",14,lime);LinearLayout options=new LinearLayout(this);
  options.addView(status,new LinearLayout.LayoutParams(0,-2,1));
  quality=button("自动");quality.setVisibility(View.GONE);options.addView(quality);root.addView(options);
  quality.setOnClickListener(v->{
   JSONArray levels=levels();
   String[] titles=new String[levels.length()+1];titles[0]="自动";
   for(int i=0;i<levels.length();i++)titles[i+1]=levels.optInt(i)+"p";
   new AlertDialog.Builder(this).setTitle("画质").setItems(titles,(dialog,pos)->{
    int value=pos==0?0:levels.optInt(pos-1);
    if(preferred!=value){preferred=value;retry=0;play();}
   }).show();
  });
  EditText search=new EditText(this);search.setHint("搜索频道或地区");search.setSingleLine();search.setTextSize(15);root.addView(search);
  list=new ListView(this);list.setDividerHeight(dp(3));root.addView(list,new LinearLayout.LayoutParams(-1,0,0.60f));
  search.addTextChangedListener(new TextWatcher(){
   public void onTextChanged(CharSequence s,int a,int b,int c){filter=s.toString().trim().toLowerCase(Locale.ROOT);render();list.setSelection(0);}
   public void afterTextChanged(Editable e){}public void beforeTextChanged(CharSequence s,int a,int b,int c){}
  });
  list.setOnItemClickListener((p,v,i,l)->{JSONObject x=shown.get(i);preferred=0;offline=false;lastVersion=x.optString("version");current=x.optString("id");title=x.optString("name");retry=0;play();});
 }
 void render(){
  shown.clear();
  for(int i=0;i<channels.length();i++){
   JSONObject x=channels.optJSONObject(i);
   if(x.optBoolean("available")&&(x.optString("id")+x.optString("name")+x.optString("group")).toLowerCase(Locale.ROOT).contains(filter))shown.add(x);
  }
  if(list.getAdapter()!=null){((BaseAdapter) list.getAdapter()).notifyDataSetChanged();return;}
  list.setAdapter(new BaseAdapter(){
   public int getCount(){return shown.size();}
   public Object getItem(int i){return shown.get(i);}
   public long getItemId(int i){return i;}
   public View getView(int i,View v,ViewGroup p){
    JSONObject x=shown.get(i);boolean on=current.equals(x.optString("id"));
    TextView t=label((on?"●  ":"▷  ")+x.optString("name")+"    ·    "+x.optString("group"),16,on?lime:white);
    t.setMinHeight(dp(54));t.setBackgroundColor(on?0xff20344a:navy);return t;
   }
  });
 }
 JSONArray levels(){
  for(int i=0;i<channels.length();i++){
   JSONObject x=channels.optJSONObject(i);
   if(current.equals(x.optString("id"))&&x.has("qualities"))return x.optJSONArray("qualities");
  }
  return new JSONArray();
 }
 void play(){
  if(!visible||current.isEmpty())return;
  reconnecting=false;final int id=++generation;
  quality.setText(preferred==0?"自动":preferred+"p");quality.setVisibility(View.GONE);
  player.stopPlayback();status.setText(title+"  ·  正在连接");render();
  Map<String,String> headers=new HashMap<>();if(!cookie.isEmpty())headers.put("Cookie",cookie);
  player.setOnPreparedListener(m->{if(id==generation){fetch();status.setText(title+"  ·  直播中");ui.postDelayed(()->{if(id==generation)retry=0;},15000);}});
  player.setOnErrorListener((m,a,b)->{reconnect(id);return true;});
  player.setOnCompletionListener(m->reconnect(id));
  String route=retry==0?(preferred==0?"/mobile/"+current:"/select/"+current+"/"+preferred):((retry%2==1?"/safe/":"/live/")+current);
  player.setVideoURI(Uri.parse(Site.URL+route+".m3u8"),headers);player.start();
  ui.postDelayed(()->{if(visible&&id==generation&&!player.isPlaying()&&player.getCurrentPosition()==0)reconnect(id);},12000);
 }
 void reconnect(int id){
  if(id!=generation||!visible)return;
  reconnecting=true;int next=++generation;int delay=Math.min(6,Math.max(2,++retry));
  status.setText(title+"  ·  正在加载，"+delay+" 秒后重试");
  ui.postDelayed(()->{if(generation==next)play();},delay*1000L);
 }
 JSONObject api(String path,JSONObject body)throws Exception{
  HttpURLConnection c=(HttpURLConnection)new URL(Site.URL+path).openConnection();
  c.setUseCaches(false);c.setConnectTimeout(9000);c.setReadTimeout(12000);c.setInstanceFollowRedirects(false);
  try{
   if(!cookie.isEmpty())c.setRequestProperty("Cookie",cookie);
   if(body!=null){
    c.setDoOutput(true);c.setRequestProperty("Content-Type","application/json");
    try(OutputStream out=c.getOutputStream()){out.write(body.toString().getBytes("UTF-8"));}
   }
   if(c.getResponseCode()!=200)throw new IOException();
   String value=c.getHeaderField("Set-Cookie");
   if(value!=null&&value.startsWith("__Host-qk="))saveSession(value.split(";")[0]);
   try(BufferedReader in=new BufferedReader(new InputStreamReader(c.getInputStream(),"UTF-8"))){
    StringBuilder s=new StringBuilder();String line;while((line=in.readLine())!=null)s.append(line);return new JSONObject(s.toString());
   }
  }finally{c.disconnect();}
 }
 void fetch(){
  if(busy||!account.isEnabled())return;busy=true;final int rev=accountRevision;
  net.execute(()->{
   try{
    JSONObject response=api("/api/channels",null);
    JSONArray rows=response.getJSONArray("channels");
    if(response.optString("viewer").isEmpty()&&!cookie.isEmpty())saveSession("");
    ui.post(()->{
     busy=false;
     if(rev!=accountRevision||isDestroyed())return;
     account.setText(cookie.isEmpty()?"登录":"退出");
     if(visible)offerUpdate(response.optInt("androidBuild"));
     channels=rows;quality.setVisibility(levels().length()>1?View.VISIBLE:View.GONE);
     boolean keep=false;
     for(int i=0;i<rows.length();i++){
      JSONObject row=rows.optJSONObject(i);
      if(!current.equals(row.optString("id")))continue;
      keep=true;
      boolean available=row.optBoolean("available");
      String version=row.optString("version","");
      boolean changed=!lastVersion.isEmpty()&&!version.isEmpty()&&!lastVersion.equals(version);
      if(available){
       if(visible&&reconnecting&&(offline||changed)){retry=0;play();}
       lastVersion=version;
      }
      offline=!available;
      break;
     }
     if(!keep&&!current.isEmpty()){
      // Never kick the viewer out during a server upgrade or temporary empty list.
      if(rows.length()>0&&!current.startsWith("auto")){generation++;player.stopPlayback();current="";}
      else if(visible&&!reconnecting){status.setText(title+"  ·  服务更新中，正在加载…");reconnect(generation);}
     }
     render();
     if(current.isEmpty())status.setText(shown.isEmpty()?"暂无可播频道，请登录或刷新":"选择频道开始观看");
    });
   }catch(Exception e){ui.post(()->{busy=false;status.setText("同步失败，稍后自动重试");});}
  });
 }
 void offerUpdate(int build){
  if(build<=notified||isFinishing())return;
  try{
   if(build<=getPackageManager().getPackageInfo(getPackageName(),0).versionCode)return;
   notified=build;
   new AlertDialog.Builder(this).setTitle("晴空电视有新版本").setMessage("频道与观看权限已自动同步。可前往下载页安装新版。")
    .setNegativeButton("稍后",null).setPositiveButton("前往更新",(d,w)->{
     try{startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW,Uri.parse(Site.URL+"/apps")));}
     catch(android.content.ActivityNotFoundException e){status.setText("请使用浏览器打开 "+Site.URL+"/apps");}
    }).show();
  }catch(android.content.pm.PackageManager.NameNotFoundException ignored){}
 }
 void auth(){
  if(!cookie.isEmpty()){submit(null,null);return;}
  LinearLayout layout=new LinearLayout(this);layout.setOrientation(1);layout.setPadding(36,10,36,10);
  EditText u=new EditText(this),p=new EditText(this);u.setHint("用户名");u.setSingleLine();p.setHint("密码");p.setInputType(129);
  layout.addView(u);layout.addView(p);
  new AlertDialog.Builder(this).setTitle("观看账号").setView(layout).setNegativeButton("取消",null).setPositiveButton("登录",(d,w)->submit(u.getText().toString().trim(),p.getText().toString())).show();
 }
 void submit(String name,String pass){
  accountRevision++;account.setEnabled(false);
  net.execute(()->{
   try{
    api("/api/session",name==null?new JSONObject().put("logout",true):new JSONObject().put("name",name).put("password",pass));
    if(name==null)saveSession("");
    ui.post(()->{account.setEnabled(true);generation++;player.stopPlayback();current="";account.setText(name==null?"登录":"退出");fetch();});
   }catch(Exception e){ui.post(()->{account.setEnabled(true);status.setText("操作失败，请检查网络或账号");});}
  });
 }
 final Runnable poll=new Runnable(){public void run(){if(visible){fetch();ui.postDelayed(this,5000);}}};
 protected void onStart(){super.onStart();visible=true;poll.run();play();}
 protected void onStop(){visible=false;generation++;ui.removeCallbacks(poll);player.stopPlayback();super.onStop();}
 protected void onDestroy(){net.shutdownNow();super.onDestroy();}
}
