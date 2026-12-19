import fs from 'node:fs'
export const groups=['CCTV 央视','香港','澳门','广东','卫视','国际英语','地方台']
const cctv='综合 财经 综艺 中文国际 体育 电影 国防军事 电视剧 纪录 科教 戏曲 社会与法 新闻 少儿 音乐 奥林匹克 农业农村'.split(' ')
const numbers='一 二 三 四 五 六 七 八 九 十 十一 十二 十三 十四 十五 十六 十七'.split(' ')
export const channels=cctv.map((n,i)=>['cctv'+(i+1),'CCTV-'+(i+1),n,0,'央视'+numbers[i]+'套 央视'+(i+1)+'套'])
channels.push(['jade','TVB','翡翠台',1],['pearl','TVB','明珠台',1],['rthk31','RTHK 31','港台电视31',1,'香港電台電視31'],['macau','TDM','澳视澳门',2],['info','TDM','澳门资讯',2],['gdsports','GDTV','广东体育',3,'广东体育频道 广东体育台 廣東體育頻道 廣東體育台 GDTV体育 GD Sports'])
export const extra=[
 ['gdnews', '广东新闻', 3, 'GuangdongNewsChannel.cn'],
 ['gdzj', '广东珠江', 3, 'GuangdongPearlRiverChannel.cn'],
 ['gdmovie', '广东影视', 3, 'GuangdongDramaMovieChannel.cn'],
 ['gdkids', '广东少儿', 3, 'GuangdongChildrensChannel.cn'],
 ['gdshow', '广东综艺', 3, 'GuangdongVarietyChannel.cn'],
 ['gdedu', '广东经济科教', 3, 'GuangdongEconomyScienceandEducationChannel.cn'],
 ['gztv', '广州综合', 3, 'GuangzhouTV.cn'],
 ['sichuan', '四川卫视', 4, 'SichuanSatelliteTV.cn'],
 ['bbcnews', 'BBC 新闻', 5, 'BBCNews.uk'],
 ['dwenglish', '德国之声英语', 5, 'DW.de'],
 ['euronews', '欧洲新闻英语', 5, 'EuronewsEnglish.fr'],
 ['nhkworld', 'NHK 环球', 5, 'NHKWorldJapan.jp'],
 ['trtworld', 'TRT 环球', 5, 'TRTWorld.tr'],
 ['cgtn', '中国国际电视台英语', 5, 'CGTN.cn'],
 ['gdtv', '广东卫视', 3, 'GuangdongSatelliteTV.cn'],
 ['sztv', '深圳卫视', 3, 'ShenzhenSatelliteTV.cn'],
 ['phoenix', '凤凰中文台', 1, 'PhoenixChineseChannel.hk'],
 ['phoenixnews', '凤凰资讯台', 1, 'PhoenixInfoNewsChannel.hk'],
 ['rthk32', '港台电视32', 1, 'RTHKTV32.hk'],
 ['tdmsports', '澳门体育', 2, 'TDMSports.mo'],
 ['tdmshow', '澳门综艺', 2, 'TDMEntertainment.mo'],
 ['tdmsat', '澳门卫视', 2, 'TDMMacauSatellite.mo'],
 ['hunan', '湖南卫视', 4, 'HunanTV.cn'],
 ['zhejiang', '浙江卫视', 4, 'ZhejiangSatelliteTV.cn'],
 ['jiangsu', '江苏卫视', 4, 'JiangsuSatelliteTV.cn'],
 ['beijing', '北京卫视', 4, 'BeijingSatelliteTV.cn'],
 ['dragon', '东方卫视', 4, 'DragonTV.cn'],
 ['gdbay', '广东大湾区', 3, '', 'GDTV'],
 ['gdpublic', '广东公共', 3, '', 'GDTV'],
 ['gzfilm', '广州影视', 3, '', 'GZTV'],
 ['gzsport', '广州竞赛', 3, '', 'GZTV'],
 ['dgnews', '东莞新闻综合', 3, 'DongguanComprehensiveNewsChannel.cn', 'DGTV'],
 ['dglife', '东莞生活资讯', 3, '', 'DGTV'],
 ['hynews', '河源综合', 3, '', 'HYTV'],
 ['hypublic', '河源公共', 3, '', 'HYTV'],
 ['phoenixhk', '凤凰香港台', 1, '', '凤凰卫视'],
 ['hoytv', 'HOY电视', 1, 'HOYTV.hk', 'HOY'],
 ['viutv', '香港99台', 1, 'ViuTV.hk', 'ViuTV'],
 ['anhui', '安徽卫视', 4, 'AnhuiTV.cn', 'AHTV'],
 ['shandong', '山东卫视', 4, 'ShandongSatelliteTV.cn', 'SDTV'],
 ['jiangxi', '江西卫视', 4, 'JiangxiTV.cn', 'JXTV'],
 ['tianjin', '天津卫视', 4, 'TianjinTV.cn', 'TJTV'],
 ['liaoning', '辽宁卫视', 4, 'LiaoningTV.cn', 'LNTV'],
 ['hebei', '河北卫视', 4, 'HebeiTV.cn', 'HEBTV'],
 ['heilongjiang', '黑龙江卫视', 4, 'HeilongjiangTV.cn', 'HLJTV'],
 ['guizhou', '贵州卫视', 4, 'GuizhouTV.cn', 'GZSTV'],
 ['yunnan', '云南卫视', 4, 'YunnanSatelliteTV.cn', 'YNTV'],
 ['qinghai', '青海卫视', 4, 'QinghaiTV.cn', 'QHTV'],
 ['guangxi', '广西卫视', 4, '', 'GXTV'],
 ['henan', '河南卫视', 4, '', 'HNTV'],
 ['hubei', '湖北卫视', 4, '', 'HBTV'],
 ['lznews', '兰州新闻综合', 6, 'LanzhouComprehensiveNewsChannel.cn', 'LZTV'],
 ['ncnews', '南昌新闻综合', 6, 'NanchangNewsGeneralistChannel.cn', 'NCTV'],
 ['asnews', '安顺新闻综合', 6, 'AnshunComprehensiveNewsChannel.cn', 'ASTV'],
 ['jscity', '江苏公共新闻', 6, 'JiangsuPublicNewsChannel.cn', 'JSTV'],
 ['hnlife', '湖南经视', 6, 'HunanEconomyChannel.cn', 'HNETV'],
 ['jxcity', '江西都市', 6, 'JiangxiCityChannel.cn', 'JXTV'],
 ['czpublic','潮州公共',3,'ChaozhouPublicChannel.cn','CZTV'],
 ['jmnews','江门综合',3,'','JMTV'],
 ['fsnews','佛山综合',3,'','FSTV'],
 ['stnews','汕头综合',3,'','STTV'],
 ['stecon','汕头经济',3,'','STTV'],
 ['gzmetro','南国都市',3,'','GZTV'],
 ['southeast','东南卫视',4,'','SETV'],
 ['hainan','海南卫视',4,'','HNTV'],
 ['sansha','三沙卫视',4,'','SSTV'],
 ['straits','海峡卫视',4,'FujianStraitsTV.cn','海峡卫视'],
 ['xiamen','厦门卫视',4,'XiamenStarTVChina.cn','厦门卫视'],
 ['gxnews','广西新闻',6,'','GXTV'],
 ['gxworld','广西国际',6,'','GXTV'],
 ['nnfilm','南宁影视娱乐',6,'','NNTV'],
 ['fzlife','福州生活',6,'','FZTV'],
 ['fzkids','福州少儿',6,'','FZTV'],
 ['fjkids','福建少儿',6,'FujianChildrensChannel.cn','FJTV'],
 ['hnent','湖南娱乐',6,'HunanEntertainmentChannel.cn','HNTV'],
 ['gannews','赣州新闻综合',6,'','GZRTV'],
 ['ycnews','宜昌三峡综合',6,'YichangSanxiaGeneralChannel.cn','YCTV'],
 ['cfnews', '赤峰新闻综合', 6, 'ChifengComprehensiveNewsChanel.cn', 'CFTV'],
 ['hrbfilm', '哈尔滨影视', 6, 'HarbinMovieChannel.cn', 'HRBTV'],
 ['lztour', '兰州文化旅游', 6, 'LanzhouCultureTourismChannel.cn', 'LZTV'],
 ['xztv', '西藏卫视', 4, 'XizangTVChinese.cn', 'XZTV'],
 ['xztibetan', '西藏藏语卫视', 4, 'XizangTVTibetan.cn', 'XZTV'],
 ['lqnews', '龙泉新闻综合', 6, '', 'LQTV'],
 ['xsnews', '象山新闻综合', 6, '', 'XSTV'],
 ['songyang', '松阳综合', 6, '', 'SYTV'],
 ['yhnews', '云和新闻综合', 6, '', 'YHTV'],
 ['sznews', '苏州新闻综合', 6, '', '苏州电视'],
 ['jingmen', '荆门新闻综合', 6, '', '荆门电视'],
 ['qingchuan', '青川综合', 6, '', 'QCTV'],
 ['xtnews', '邢台综合', 6, '', 'XTTV'],
 ['yanews', '雅安新闻综合', 6, '', 'YATV'],
 ['qingtian', '青田电视台', 6, '', 'QTTV'],
 ['jinyun', '缙云新闻综合', 6, '', 'JYTV'],
 ['xslife', '萧山生活', 6, '', '萧山电视'],
 ['szculture', '苏州文化生活', 6, '', '苏州电视'],
 ['szlife', '苏州生活资讯', 6, '', '苏州电视'],
 ['szecon', '苏州社会经济', 6, '', '苏州电视'],
 ['hdkj', '邯郸科技教育', 6, '', '邯郸电视'],
 ['changli', '昌黎综合', 6, '', 'CLTV'],
 ['pingquan', '平泉综合', 6, '', 'PQTV'],
 ['xtlife', '邢台生活', 6, '', 'XTTV']
]
for(const [id,title,group,tag,brand=id.toUpperCase()] of extra)channels.push([id,brand,title,group,tag])
export const ids=channels.map(c=>c[0])
export const groupOf=new Map(channels.map(([id,,,g])=>[id,g]))
export function baseURL(){
 const env=fs.existsSync('.env')?fs.readFileSync('.env','utf8'):''
 const domain=process.env.TV_DOMAIN||env.match(/^TV_DOMAIN=([\w.-]+)\s*$/m)?.[1]
 const base=process.env.TV_PUBLIC_URL||env.match(/^TV_PUBLIC_URL=(\S+)$/m)?.[1]||(domain?'https://'+domain:'')
 if(!base)return ''
 const u=new URL(base)
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error('Invalid TV_PUBLIC_URL')
 return u.origin
}
export function directory(snapshot,active,base){
 const states=new Map(snapshot.channels.map(row=>[row.id,row]))
 return channels.map(([id,brand,title,group])=>{
  const state=states.get(id)
  const available=active(id)&&['online','fallback'].includes(state?.state)
  return {id,name:brand+' '+title,group:groups[group],state:state?.state||'empty',checked:state?.checked||null,available,url:available?base+'/live/'+id+'.m3u8':null}
 })
}
export function m3u(rows){
 const lines=['#EXTM3U']
 for(const c of rows)if(c.available){
  lines.push('#EXTINF:-1 tvg-id="'+c.id+'" tvg-name="'+c.name+'" group-title="'+c.group+'",'+c.name,c.url)
 }
 return lines.join('\n')+'\n'
}
