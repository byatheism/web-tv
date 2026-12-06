using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Runtime.InteropServices;
using System.Drawing;
using System.Windows.Forms;

static class Program {
    [STAThread] static void Main() {
        ApplicationConfiguration.Initialize();
        try { using var vault = new Vault(); if (!vault.Unlock()) return; Application.Run(new Manager(vault)); }
        catch (Exception e) { MessageBox.Show(e.Message,"DOC TV Manager",MessageBoxButtons.OK,MessageBoxIcon.Error); }
    }
}
sealed class Vault : IDisposable {
    readonly string dir=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"DOC-TV-Manager-Native");
    byte[]? key; byte[] salt = [];
    public bool Unlock() {
        Directory.CreateDirectory(dir); var file=Path.Combine(dir,"vault.json");
        if(!File.Exists(file)) {
            var p=Ask("Создайте пароль (не менее 16 символов)",true);
            if(p==null)return false;
            salt=RandomNumberGenerator.GetBytes(32); key=Derive(p,salt); Save(""); return true;
        }
        var data=JsonNode.Parse(File.ReadAllText(file))!;
        salt=Convert.FromBase64String((string)data["salt"]!);
        for(int i=0;i<5;i++) {
            var p=Ask("Введите пароль администратора",false); if(p==null)return false;
            key=Derive(p,salt);
            try { Read(); return true; } catch(CryptographicException) { CryptographicOperations.ZeroMemory(key); key=null; Thread.Sleep(1000); MessageBox.Show("Неверный пароль."); }
        }
        return false;
    }
    static byte[] Derive(string p, byte[] salt)=>Rfc2898DeriveBytes.Pbkdf2(p,salt,600000,HashAlgorithmName.SHA256,32);
    public string Read() {
        var d=JsonNode.Parse(File.ReadAllText(Path.Combine(dir,"vault.json")))!;
        byte[] nonce=Convert.FromBase64String((string)d["nonce"]!), tag=Convert.FromBase64String((string)d["tag"]!), cipher=Convert.FromBase64String((string)d["cipher"]!), plain=new byte[cipher.Length];
        using var aes=new AesGcm(key!,16); aes.Decrypt(nonce,cipher,tag,plain);
        try{return Encoding.UTF8.GetString(plain);}finally{CryptographicOperations.ZeroMemory(plain);}
    }
    public void Save(string token) {
        byte[] nonce=RandomNumberGenerator.GetBytes(12), tag=new byte[16], plain=Encoding.UTF8.GetBytes(token), cipher=new byte[plain.Length];
        try {using var aes=new AesGcm(key!,16);aes.Encrypt(nonce,plain,cipher,tag);}
        finally {CryptographicOperations.ZeroMemory(plain);}
        var data=new JsonObject {["salt"]=Convert.ToBase64String(salt),["nonce"]=Convert.ToBase64String(nonce),["tag"]=Convert.ToBase64String(tag),["cipher"]=Convert.ToBase64String(cipher)};
        var f=Path.Combine(dir,"vault.json");File.WriteAllText(f+".tmp",data.ToJsonString());File.Move(f+".tmp",f,true);
    }
    public static string? Ask(string prompt,bool confirm) {
        using var f=new Form{Text="DOC TV Manager — доступ",StartPosition=FormStartPosition.CenterScreen,ClientSize=new Size(450,confirm?190:145),FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,Font=new Font("Segoe UI",10)};
        var p=new TextBox{Left=20,Top=52,Width=410,UseSystemPasswordChar=true,MaxLength=256};
        var q=new TextBox{Left=20,Top=88,Width=410,UseSystemPasswordChar=true,Visible=confirm,MaxLength=256};
        var ok=new Button{Text="Войти",Left=320,Top=confirm?140:100,Width=110,DialogResult=DialogResult.OK};
        f.Controls.AddRange([new Label{Text=prompt,Left=20,Top=15,Width=420,Height=32},p,q,ok]);f.AcceptButton=ok;
        while(f.ShowDialog()!=DialogResult.OK)return null;
        if(confirm&&(p.Text.Length<16||p.Text!=q.Text)){MessageBox.Show("Пароль должен содержать не менее 16 символов; повтор должен совпадать.");return Ask(prompt,true);}
        return p.Text;
    }
    public void Dispose(){if(key!=null)CryptographicOperations.ZeroMemory(key);}
}
sealed class Manager : Form {
    const string Repo="https://api.github.com/repos/byatheism/web-tv/";
    readonly Vault vault; readonly HttpClient http=new(new HttpClientHandler{AllowAutoRedirect=false}){Timeout=TimeSpan.FromSeconds(40)};
    readonly DataGridView grid=new(){Dock=DockStyle.Fill,ReadOnly=true,AllowUserToAddRows=false,AllowUserToDeleteRows=false,AutoSizeColumnsMode=DataGridViewAutoSizeColumnsMode.Fill,SelectionMode=DataGridViewSelectionMode.FullRowSelect,MultiSelect=false,RowHeadersVisible=false,BackgroundColor=Color.White,BorderStyle=BorderStyle.None};
    readonly TextBox search=new(){Width=280,PlaceholderText="Поиск по названию, автору, циклу"};
    readonly ComboBox filter=new(){Width=160,DropDownStyle=ComboBoxStyle.DropDownList};
    readonly Label status=new(){Dock=DockStyle.Bottom,Height=35,Padding=new Padding(12,7,0,0)};
    readonly FlowLayoutPanel bar=new(){Dock=DockStyle.Top,Height=88,Padding=new Padding(8),WrapContents=true};
    JsonObject? original,draft,schedule; string sha="",head="",token=""; bool busy;
    static readonly JsonSerializerOptions Pretty=new(){WriteIndented=true,Encoder=System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping};
    public Manager(Vault v) {
        vault=v;Text="DOC TV Manager 0.2.0";Font=new Font("Segoe UI",10);Size=new Size(1160,720);MinimumSize=new Size(750,450);StartPosition=FormStartPosition.CenterScreen;BackColor=Color.FromArgb(244,246,249);
        grid.Columns.Add("title","Название");grid.Columns.Add("cat","Категория");grid.Columns.Add("series","Цикл");grid.Columns.Add("duration","Сек.");grid.Columns.Add("state","Статус");grid.Columns[0].FillWeight=220;grid.Columns[1].FillWeight=105;grid.Columns[2].FillWeight=105;grid.Columns[3].FillWeight=45;grid.Columns[4].FillWeight=75;
        grid.AlternatingRowsDefaultCellStyle.BackColor=Color.FromArgb(245,248,252);grid.RowTemplate.Height=34;
        filter.Items.AddRange(["Все рабочие","В эфире","Снятые","Удалённые","Все"]);filter.SelectedIndex=0;
        bar.Controls.Add(search);bar.Controls.Add(filter);
        AddButton("Подключить",Connect);AddButton("Обновить",Reload);AddButton("Добавить",()=>Edit(null));AddButton("Править",()=>Edit(Selected()));AddButton("Снять / вернуть",Toggle);AddButton("Удалить",Delete);AddButton("Импорт YouTube",Import);AddButton("Отменить",Discard);AddButton("Опубликовать",Publish);
        Controls.Add(grid);Controls.Add(bar);Controls.Add(status);
        search.TextChanged+=(_,_)=>Render();filter.SelectedIndexChanged+=(_,_)=>Render();
        grid.CellDoubleClick+=async(_,e)=>{if(e.RowIndex>=0)await Run(()=>Edit(Selected()));};
        FormClosing+=(_,e)=>{if(busy||Dirty()&&MessageBox.Show("Закрыть без сохранения черновика?","DOC TV",MessageBoxButtons.YesNo)!=DialogResult.Yes)e.Cancel=true;};
        Shown+=async(_,_)=>{token=vault.Read();if(token.Length>0)await Run(Reload);else status.Text="Подключите GitHub для загрузки каталога.";};
    }
    void AddButton(string text,Func<Task> action){var b=new Button{Text=text,AutoSize=true,Height=32,Margin=new Padding(3)};b.Click+=async(_,_)=>await Run(action);bar.Controls.Add(b);}
    async Task Run(Func<Task> action){if(busy)return;busy=true;bar.Enabled=false;grid.Enabled=false;try{await action();}catch(Exception e){MessageBox.Show(e.Message,"DOC TV",MessageBoxButtons.OK,MessageBoxIcon.Warning);}finally{busy=false;bar.Enabled=true;grid.Enabled=true;Render();}}
    bool Dirty()=>draft!=null&&original!=null&&!JsonNode.DeepEquals(draft,original);
    JsonObject Videos=>draft?["videos"] as JsonObject??throw new InvalidOperationException("Сначала подключите GitHub.");
    static string S(JsonNode? n,string field)=>n?[field]?.ToString()??"";
    static string State(JsonNode? n)=>S(n,"status") is "" or "active"?"active":S(n,"status");
    string? Selected()=>grid.SelectedRows.Count==0?null:grid.SelectedRows[0].Tag as string;
    void Render(){var selected=Selected();grid.Rows.Clear();if(draft==null)return;int active=0,paused=0,deleted=0;foreach(var (id,v) in Videos){string state=State(v);if(state=="active")active++;else if(state=="paused")paused++;else deleted++;if(filter.SelectedIndex==0&&state=="deleted"||filter.SelectedIndex==1&&state!="active"||filter.SelectedIndex==2&&state!="paused"||filter.SelectedIndex==3&&state!="deleted")continue;var text=string.Join(" ",S(v,"title"),S(v,"author"),S(v,"series"),S(v,"category"));if(!text.Contains(search.Text,StringComparison.CurrentCultureIgnoreCase))continue;int row=grid.Rows.Add(S(v,"title"),S(v,"category"),S(v,"series"),S(v,"durationSeconds"),state=="active"?"В эфире":state=="paused"?"Снято":"Удалено");grid.Rows[row].Tag=id;if(id==selected)grid.Rows[row].Selected=true;}status.Text=$"В эфире: {active}   Снято: {paused}   Удалено: {deleted}   Версия: {S(draft,"version")}   "+(Dirty()?"● Черновик не опубликован":"");}
    async Task<JsonNode?> Api(string path,HttpMethod? method=null,JsonNode? body=null){
        if(string.IsNullOrWhiteSpace(token))throw new InvalidOperationException("Подключите GitHub.");
        using var req=new HttpRequestMessage(method??HttpMethod.Get,Repo+path);req.Headers.Authorization=new AuthenticationHeaderValue("Bearer",token);req.Headers.UserAgent.ParseAdd("DOC-TV-Manager/0.2");req.Headers.Accept.ParseAdd("application/vnd.github+json");req.Headers.Add("X-GitHub-Api-Version","2022-11-28");
        if(body!=null)req.Content=new StringContent(body.ToJsonString(),Encoding.UTF8,"application/json");
        using var result=await http.SendAsync(req);if(!result.IsSuccessStatusCode)throw new InvalidOperationException($"GitHub: HTTP {(int)result.StatusCode}. Проверьте права токена или актуальность данных.");
        if((int)result.StatusCode==204)return null;return JsonNode.Parse(await result.Content.ReadAsStringAsync());
    }
    async Task Connect(){var p=Vault.Ask("Токен GitHub (Contents + Actions + Pull requests)",false);if(p==null)return;var old=token;token=p.Trim();try{await Reload();vault.Save(token);}catch{token=old;throw;}}
    async Task<(JsonObject doc,string hash)> ReadFile(string name,string revision){var r=await Api("contents/data/"+name+"?ref="+revision);return ((JsonObject)JsonNode.Parse(Convert.FromBase64String(S(r,"content")))!,S(r,"sha"));}
    async Task Reload(){if(Dirty()&&MessageBox.Show("Отменить черновик?","DOC TV",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;var branch=await Api("branches/main");var h=S(branch?["commit"],"sha");var c=await ReadFile("videos.json",h);var s=await ReadFile("schedule.json",h);head=h;sha=c.hash;original=c.doc;draft=(JsonObject)original.DeepClone();schedule=s.doc;Render();}
    Task Discard(){if(Dirty()&&MessageBox.Show("Отменить изменения?","DOC TV",MessageBoxButtons.YesNo)==DialogResult.Yes)draft=(JsonObject)original!.DeepClone();return Task.CompletedTask;}
    Task Toggle(){var id=Selected();if(id==null)return Task.CompletedTask;var v=Videos[id]!;if(State(v)=="deleted")throw new InvalidOperationException("Удалённая запись неизменяема.");if(State(v)=="active")v["status"]="paused";else ((JsonObject)v).Remove("status");return Task.CompletedTask;}
    Task Delete(){var id=Selected();if(id!=null&&State(Videos[id])!="deleted"&&MessageBox.Show("Удалить из рабочей видеотеки? История сохранится.","DOC TV",MessageBoxButtons.YesNo)==DialogResult.Yes)Videos[id]!["status"]="deleted";return Task.CompletedTask;}
    Task Edit(string? id){
        var videos=Videos;var old=id==null?null:videos[id];if(State(old)=="deleted")throw new InvalidOperationException("Удалённая запись неизменяема.");
        using var f=new EntryDialog("Видео",["Ссылка YouTube или HTTPS","Название","Категория","Цикл","Номер серии","Длительность (сек.)","Автор","Страна","Год","Описание"],[old==null?"":Source(old),S(old,"title"),S(old,"category"),S(old,"series"),S(old,"episode"),S(old,"durationSeconds"),S(old,"author"),S(old,"country"),S(old,"year"),S(old,"summary")]);
        if(old!=null){f.Fields[0].ReadOnly=true;f.Fields[5].ReadOnly=true;f.Fields[2].ReadOnly=true;}
        if(f.ShowDialog()!=DialogResult.OK)return Task.CompletedTask;
        string[] a=f.Values;if(string.IsNullOrWhiteSpace(a[1])||string.IsNullOrWhiteSpace(a[2])||!int.TryParse(a[5],out int dur)||dur<1||dur>86400)throw new InvalidOperationException("Нужны название, категория и длительность 1–86400 с.");
        var v=old==null?new JsonObject():(JsonObject)old.DeepClone();
        if(old==null){if(!Uri.TryCreate(a[0],UriKind.Absolute,out var uri)||uri.Scheme!="https"||uri.UserInfo!=""||!uri.IsDefaultPort)throw new InvalidOperationException("Нужна HTTPS-ссылка.");
            var yt=YoutubeId(uri);v["source"]=yt!=null?new JsonObject{["type"]="youtube",["videoId"]=yt}:new JsonObject{["type"]="file",["url"]=uri.AbsoluteUri};
            if(videos.Any(x=>JsonNode.DeepEquals(x.Value?["source"],v["source"])))throw new InvalidOperationException("Источник уже есть в каталоге.");
            id=yt!=null?"yt-"+yt:"file-"+Guid.NewGuid().ToString("N");if(videos.ContainsKey(id))throw new InvalidOperationException("Дубликат.");
            if(a[2]=="Веб-камеры"){v["live"]=true;dur=86400;}
        }
        string[] keys=["title","category","series","episode","author","country","year","summary"];int[] indexes=[1,2,3,4,6,7,8,9];for(int i=0;i<keys.Length;i++){if(keys[i]=="episode")continue; if(a[indexes[i]].Length>0)v[keys[i]]=a[indexes[i]];else v.Remove(keys[i]);}
        if(a[4]!=""&&(!int.TryParse(a[4],out var ep)||ep<1||a[3]==""))throw new InvalidOperationException("Для номера серии нужен цикл и положительный номер.");
        if(a[4]=="")v.Remove("episode");else v["episode"]=int.Parse(a[4]);v["durationSeconds"]=dur;videos[id!]=v;return Task.CompletedTask;
    }
    static string Source(JsonNode v)=>S(v["source"],"type")=="youtube"?"https://www.youtube.com/watch?v="+S(v["source"],"videoId"):S(v["source"],"url");
    static string? YoutubeId(Uri u){if(u.Host is not ("youtu.be" or "youtube.com" or "www.youtube.com" or "m.youtube.com"))return null;string id=u.Host=="youtu.be"?u.AbsolutePath.Trim('/'):(u.AbsolutePath=="/watch"?u.Query.TrimStart('?').Split('&').FirstOrDefault(x=>x.StartsWith("v="))?[2..]??"":u.AbsolutePath.Split('/').Last());if(!System.Text.RegularExpressions.Regex.IsMatch(id,"^[A-Za-z0-9_-]{11}$"))throw new InvalidOperationException("Нужна ссылка на отдельное видео YouTube.");return id;}
    async Task Publish(){
        if(!Dirty())return;if(MessageBox.Show("Создать проверяемое предложение изменений на GitHub? Эфир изменится только после проверки и слияния.","DOC TV",MessageBoxButtons.YesNo)!=DialogResult.Yes)return;
        var current=await Api("branches/main");var h=S(current?["commit"],"sha");if(h!=head)throw new InvalidOperationException("Основная ветка изменилась. Черновик сохранён; обновите каталог перед публикацией.");
        var active=Videos.Where(x=>State(x.Value)=="active").ToArray();if(!active.Any(x=>S(x.Value,"category")=="Веб-камеры"))throw new InvalidOperationException("Оставьте хотя бы одну активную камеру.");
        var c=(JsonObject)draft!.DeepClone();c["version"]=(int)original!["version"]!+1;
        var branch="manager/"+Guid.NewGuid().ToString("N");await Api("git/refs",HttpMethod.Post,new JsonObject{["ref"]="refs/heads/"+branch,["sha"]=head});
        await Api("contents/data/videos.json",HttpMethod.Put,new JsonObject{["message"]="DOC TV: propose catalogue changes",["content"]=Convert.ToBase64String(Encoding.UTF8.GetBytes(c.ToJsonString(Pretty)+"\n")),["sha"]=sha,["branch"]=branch});
        var pr=await Api("pulls",HttpMethod.Post,new JsonObject{["title"]="DOC TV: обновление каталога",["head"]=branch,["base"]="main",["body"]="Предложение DOC TV Manager. Проверьте результаты Freeze programme и изменения каталога перед Merge."});
        MessageBox.Show("Предложение создано: "+S(pr,"html_url")+"\nПроверьте тесты и объедините его в GitHub.","DOC TV");draft=(JsonObject)original.DeepClone();
    }
    async Task Import(){if(Dirty())throw new InvalidOperationException("Сначала опубликуйте или отмените черновик.");using var f=new EntryDialog("Импорт YouTube",["Ссылка","Тип: video или playlist","Раздел: documentary, game, webcam, stone","Цикл"],["","video","documentary",""]);if(f.ShowDialog()!=DialogResult.OK)return;var a=f.Values;if(!Uri.TryCreate(a[0],UriKind.Absolute,out var u)||u.Scheme!="https"||u.Host is not ("youtube.com" or "www.youtube.com" or "m.youtube.com" or "youtu.be")||a[1] is not ("video" or "playlist")||a[2] is not ("documentary" or "game" or "webcam" or "stone"))throw new InvalidOperationException("Проверьте ссылку, тип и раздел.");await Api("actions/workflows/add-video.yml/dispatches",HttpMethod.Post,new JsonObject{["ref"]="main",["inputs"]=new JsonObject{["source"]=a[0],["kind"]=a[1],["media_type"]=a[2],["series"]=a[3]}});MessageBox.Show("Импорт запущен. Проверьте предложение в GitHub.");}
}
sealed class EntryDialog : Form {
    public TextBox[] Fields{get;} public string[] Values=>Fields.Select(x=>x.Text.Trim()).ToArray();
    public EntryDialog(string title,string[] labels,string[] values){Text=title;Font=new Font("Segoe UI",10);StartPosition=FormStartPosition.CenterParent;ClientSize=new Size(600,labels.Length*40+65);FormBorderStyle=FormBorderStyle.FixedDialog;MaximizeBox=false;Fields=new TextBox[labels.Length];for(int i=0;i<labels.Length;i++){var l=new Label{Text=labels[i],Left=12,Top=12+i*40,Width=230,Height=34};var t=new TextBox{Left=245,Top=12+i*40,Width=340,Text=values[i]};Fields[i]=t;Controls.Add(l);Controls.Add(t);}var ok=new Button{Text="Сохранить",Left=460,Top=labels.Length*40+16,Width=125,Height=32,DialogResult=DialogResult.OK};Controls.Add(ok);AcceptButton=ok;}
}
