/*
 * FQNovel Smart Clean v26
 * 番茄小说精准广告净化
 * 重点：阅读页广告（翻页信息流、章末 / 章节断开处广告、10 页插入广告）、开屏 / 横幅
 * 原则：只删能明确识别的广告；不碰正文、推荐、段评、听书、抖音商城、小火人
 * 适配：Egern / Surge / Quantumult X（http-response，需 MITM 并信任证书）
 *
 * 相对 v25 的改动（2026-12-13，Vale 反馈 Egern 装 v27 模块后听书不能播，
 * 关掉模块能播）：
 * 1. 短剧卡判定收紧：「播放全集」文案单独出现不再删，必须同时带短剧字段
 *    或集数/播放字段。听书数据也可能带「全集」类文案，v25 的判定太宽，
 *    可能把听书条目误删。
 * 2. 听书数据保护：对象带 main_url / audio_url / tts / listen 等听书字段时，
 *    永不判定为短剧卡。
 * 其余逻辑和 v25 一致。模块 v28 同步拿掉 MITM 列表里的 *.fqnovelvod.com
 *（听书音频 CDN，没有重写和脚本在用，MITM 它纯属风险）。
 * 相对 v24 的改动（2026-12-13，Vale 阅读页截图：章节中间插入短剧推广卡）：
 * 阅读页章节中间会插入短剧推广卡（封面视频 +「播放全集」按钮 + 全 N 集），
 * 它不是穿山甲广告，数据里没有 ad_id / rit / slotid 这类广告标识，
 * v24 的广告识别完全碰不到它；如果整份响应只有这张卡、没有其它广告特征，
 * 前置检查还会直接放行、连清洗都不跑。
 * 1. 新增短剧推广卡识别：对象带 playlet / shortdrama / duanju 等短剧字段，
 *    且带集数 / 播放 / 视频字段，或字符串值里有「播放全集」，判定为推广卡整段删。
 * 2. 只在阅读上下文（请求 URL 含 reader / chapter / content）里删短剧卡，
 *    书城底部的「短剧」入口和短剧内容本身不受影响。
 * 3. 前置检查同步：阅读上下文的响应里出现短剧特征也触发清洗。
 * 其余逻辑和 v24 一致（听书直通、白名单、大 ID 保护都不变）。
 * 相对 v23 的改动（v23 上线后听书还是播不出来）：
 * 1. 模块里的 fqnovelvod 重写整条删掉：听书音频就是 VOD 文件，走
 *    /video/ 路径，无法确认后缀到底是 .m4a 还是 .mp4——只拦 .mp4
 *    的做法赌错了就会继续拦音频。干脆整条删掉，音频不管什么后缀都
 *    能下载。代价：fqnovelvod 的视频广告不再走网络层拦截（阅读页、
 *    章末、10 页插入、开屏广告仍由脚本和其他规则处理）。
 * 2. 模块的脚本地址改成 ?v=24：强制 Egern / Surge 重新拉脚本，排除
 *    旧脚本缓存还在跑 v22 的可能。重新导入 v24 模块即生效。
 * 3. 脚本本身和 v23 一样：/reader/audio/（听书 playinfo）响应原样返回。
 *
 * 相对 v22 的改动（修复 v22 上线后听书播不出来的问题）：
 * 1. 音频直通：请求 URL 含 /reader/audio/（听书 playinfo 接口）时，响应原样返回，
 *    不解析、不改写。听书音频地址就来自这个接口（data[0].main_url），音频条目
 *    可能带 ad_id / ad_url（听书的音频广告机制），v22 的 isAdObject 会把整个
 *    条目连同 main_url 一起删掉，data 变空数组，听书就拿不到音频地址。
 *    音频接口不返回阅读页广告，根本不需要清洗，直接放行最安全。
 * 2. 模块里的 fqnovelvod 重写同步收窄：只拦 .mp4 视频广告，不再拦 /video/ 下
 *    的所有文件，.m4a 音频文件可以正常下载（见模块文件注释）。
 *
 * 相对 v21 的改动（修复 v20 模块上线后推荐、段评加载不出来的问题）：
 * 1. 前置检查：响应里没有任何广告特征时，原样返回，不解析、不改写。
 *    推荐、段评这类正常响应不再经过 JSON 往返，不会被误伤。
 * 2. 保护 19 位大 ID：book_id / chapter_id / comment_id 这类数字先包成占位字符串，
 *    改完再原样还原。JSON.parse 会把 19 位整数精度弄丢，之前可能导致客户端翻页、点赞
 *    用的 ID 对不上，直接加载失败。
 * 3. 删掉弱标识规则：click_url + track_url 成对出现不再判定为广告。
 *    推荐位、分享卡片也带点击和统计链接，之前会被整段删掉。
 * 4. banner / promotion / commercial 不再整段删：这些是通用键名，推荐轮播图、
 *    图书推广也用它们，之前会把推荐位清空。真正的横幅广告由广告标识识别，
 *    或走网络层拦截。
 */

let body = $response.body;

// ---------- 工具 ----------
function normalize(key) {
    return String(key).replace(/[_-\s]/g, "").toLowerCase();
}

// ---------- v22 前置检查：没有广告特征就原样返回 ----------
// 只认明确的广告证据，不认 banner / promotion 这类通用键名
var HINT_KEYS = "ad|ads|adinfo|adlist|addata|aditems|aditem|adcontent|adunit|adslot|adslots|admaterials|admaterial|adconfig|adrequest|adresponse|admodel|adstrategy|adresult|advert|advertinfo|advertisement|advertisements|advertising|insertad|insertads|flowad|flowads|flowadlist|readerad|readerads|readeradlist|chapterad|chapterads|chapteradlist|rewardad|rewardads|splashad|splashads|interstitialad|interstitialads|adid|adtype|adsource|admaterialid|adpackage|adtrackurl|adclickurl|adlabel|adtag|adtitle|adtext|addesc|adposition|adpos|slotid|rit|sponsored|issponsored|adurl|adlink|adlanding|adclick|adtrack|adimpression|adimage|advideo|adcountdown|adskip|adclose|adaction|adcreative|adrequestid|adnetwork|adplatform|advertiser|adformat|adsize|adstyle|adshow|adview|adexposure|adreport|adlog|adtrace|admonitor|adstat|adstats|adext|adextra|adparams|nativead|feedad|inlinead|contentad|pagead|readad|novelad|chapterendad|insertpagead|textad|linkad|videoad|fullscreenad|floatad|floatads|popupad|dialogad|cardad|cellad|bannerad";
var HINT_VALUES = "ad|ads|advert|advertisement|advertising|sponsored|feedad|nativead|cardad|inlinead|pagead|chapterad|readerad|flowad|insertad|bannerad|videoad|textad|linkad|splashad|rewardad|interstitialad|fullscreenad|floatad|popupad|dialogad";

function hasAdHint(s, isReaderCtx) {
    if (s.indexOf("广告") !== -1) return true;
    // v25：阅读上下文里出现短剧推广特征，也要跑清洗（卡本身没有广告标识）
    if (isReaderCtx) {
        if (s.indexOf("播放全集") !== -1 || s.indexOf("短剧") !== -1) return true;
        var low = s.toLowerCase();
        if (low.indexOf("playlet") !== -1 || low.indexOf("shortdrama") !== -1 ||
            low.indexOf("shortplay") !== -1 || low.indexOf("minidrama") !== -1 ||
            low.indexOf("duanju") !== -1 || low.indexOf("hongguo") !== -1) return true;
    }
    var t = s.replace(/[_-\s]/g, "").toLowerCase();
    if (new RegExp('"(' + HINT_KEYS + ')"\\s*:').test(t)) return true;
    if (new RegExp('"(' + HINT_VALUES + ')"').test(t)) return true;
    return false;
}

// ---------- 白名单：抖音商城 / 小火人 ----------
// 命中下面任一词干的键，整段数据原样保留
const protectStems = [
    "mall", "shop", "store", "goods", "product", "sku",
    "orderid", "orderno", "orderinfo", "coupon", "cart",
    "fire", "flame", "streak", "huoren"
];

function protectKeyMatch(k) {
    for (let i = 0; i < protectStems.length; i++) {
        let s = protectStems[i];
        if (k === s || k.indexOf(s) === 0 || k.slice(-s.length) === s) return true;
    }
    return false;
}

// 值里出现这些词，也保护（只看对象自己那一层的字符串值）
const protectValues = ["小火人", "抖音商城"];

function isProtected(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    for (let key in obj) {
        if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
        if (protectKeyMatch(normalize(key))) return true;
        let v = obj[key];
        if (typeof v === "string") {
            for (let i = 0; i < protectValues.length; i++) {
                if (v.indexOf(protectValues[i]) !== -1) return true;
            }
        }
    }
    return false;
}

// ---------- 广告字段：整段删 ----------
// 键名先规范化（去 _ - 空格、转小写）再比对
// v22：删掉 banner / promotion / commercial（通用键名，推荐轮播和图书推广也用）
const adKeys = new Set([
    "ad", "ads", "adinfo", "adlist", "addata", "aditems", "aditem",
    "adcontent", "adunit", "adslot", "adslots", "admaterials", "admaterial",
    "adconfig", "adrequest", "adresponse", "admodel", "adstrategy", "adresult",
    "advert", "advertinfo", "advertisement", "advertisements", "advertising",
    "insertad", "insertads", "flowad", "flowads", "flowadlist",
    "readerad", "readerads", "readeradlist",
    "chapterad", "chapterads", "chapteradlist",
    "rewardad", "rewardads", "splashad", "splashads",
    "interstitialad", "interstitialads",
    "adid", "adtype", "adsource", "admaterialid", "adpackage",
    "adtrackurl", "adclickurl",
    // v21 新增：位置 / 素材 / 标识
    "adlabel", "adtag", "adtitle", "adtext", "addesc",
    "adposition", "adpos", "slotid", "rit",
    "sponsored", "issponsored",
    "adurl", "adlink", "adlanding", "adclick", "adtrack",
    "adimpression", "adimage", "advideo",
    "adcountdown", "adskip", "adclose", "adaction", "adcreative",
    "adrequestid", "adnetwork", "adplatform", "advertiser",
    "adformat", "adsize", "adstyle",
    "adshow", "adview", "adexposure", "adreport", "adlog", "adtrace",
    "admonitor", "adstat", "adstats",
    "adext", "adextra", "adparams",
    // v21 新增：更多广告形态
    "nativead", "feedad", "inlinead", "contentad", "pagead",
    "readad", "novelad", "chapterendad", "insertpagead",
    "textad", "linkad", "videoad", "fullscreenad",
    "floatad", "floatads", "popupad", "dialogad", "cardad", "cellad",
    "bannerad"
]);

// 复合广告字段：xxx + ad + 后缀
function isAdKey(key) {
    let k = normalize(key);
    if (adKeys.has(k)) return true;
    if (/^(reader|chapter|flow|insert|insertpage|readpage|splash|reward|interstitial|native|feed|inline|page|video|text|link|banner|float|popup|dialog|content|novel)(end)?ads?(info|list|data|item|position|pos|label|tag|type|url|id|slot|config|request|response|material|source|click|track|count)?$/.test(k)) {
        return true;
    }
    return false;
}

// ---------- 广告类型值 ----------
// 类型类字段的取值，先规范化再比对
const adTypeValues = new Set([
    "ad", "ads", "advert", "advertisement", "advertising",
    "banner", "bannerad", "insertad", "flowad", "feedad", "nativead",
    "cardad", "inlinead", "pagead", "chapterad", "readerad",
    "videoad", "textad", "linkad", "splashad", "rewardad",
    "interstitialad", "fullscreenad", "floatad", "popupad", "dialogad",
    "sponsored",
    "adbanner", "adcard", "adnative", "adfeed", "advideo", "adtext",
    "adlink", "adpage", "adchapter", "adreader", "adsplash",
    "adreward", "adinterstitial", "adfullscreen", "adfloat",
    "adpopup", "addialog", "adinline", "adcontent", "adnovel"
]);

const adTypeKeys = new Set([
    "type", "itemtype", "celltype", "viewtype", "cardtype",
    "contenttype", "schematype", "subtype", "layouttype",
    "moduletype", "blocktype", "componenttype", "templatetype", "kind"
]);

function isAdType(key, value) {
    let k = normalize(key);
    if (k === "isad" || k === "isadvertisement" || k === "issponsored" || k === "sponsored") {
        return value === true || value === 1 || value === "1";
    }
    if (adTypeKeys.has(k) && typeof value === "string") {
        let v = normalize(value);
        if (adTypeValues.has(v)) return true;
        let t = value.trim();
        if (t === "广告" || t.indexOf("广告") === 0) return true;
    }
    return false;
}

// ---------- 广告对象标识 ----------
// 强标识：出现一个、值非空，即判定为广告对象
// v22：删掉弱标识规则（click_url + track_url 成对即判广告），推荐位和分享卡片也带这两类链接
const strongMarkers = new Set([
    "adid", "creativeid", "adslotid", "admaterialid", "slotid", "rit",
    "adsource", "advertiserid", "advertiser",
    "adlabel", "adposition", "adpos",
    "adurl", "adlink", "landingurl",
    "adcreative", "adrequestid", "adnetwork", "adplatform",
    "adtext", "addesc", "adtitle", "adimage", "advideo", "adtag",
    "adclickurl", "adtrackurl"
]);

function isAdObject(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    if (isProtected(obj)) return false;
    for (let key in obj) {
        if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
        let k = normalize(key);
        let value = obj[key];
        if (isAdType(key, value)) return true;
        // 标签直接写“广告”
        if ((k === "label" || k === "tag" || k === "adlabel" || k === "adtag") && typeof value === "string") {
            let t = value.trim();
            if (t === "广告" || t.indexOf("广告") === 0) return true;
        }
        if (strongMarkers.has(k)) {
            if (value !== null && value !== "" && value !== false && value !== 0) return true;
        }
    }
    return false;
}

// ---------- v25 短剧推广卡识别 ----------
// 章节中间插入的短剧推广卡（封面视频 +「播放全集」+ 全 N 集）不是穿山甲广告，
// 没有 ad_id / rit / slotid，靠短剧字段 + 集数/播放字段，或「播放全集」文案识别。
// 只在阅读上下文（URL 含 reader / chapter / content）里删，短剧入口和内容不受影响。
var isReaderCtx = false;
const dramaStems = ["playlet", "shortdrama", "shortplay", "minidrama", "duanju", "hongguo"];
const dramaSupport = ["episode", "playurl", "videourl", "seriesid", "dramaid", "totalepisodes", "episodecount"];
// v26：听书字段保护，带这些键的对象永不判定为短剧卡
const audioStems = ["mainurl", "audiourl", "audioid", "audioinfo", "tts", "listen", "voice", "audiodata", "audiochapter"];

function isDramaCard(obj) {
    if (!isReaderCtx) return false;
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return false;
    if (isProtected(obj)) return false;
    let stemHit = false, supportHit = false, playAllHit = false, dramaTextHit = false;
    for (let key in obj) {
        if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
        let k = normalize(key);
        for (let i = 0; i < audioStems.length; i++) {
            if (k.indexOf(audioStems[i]) !== -1) return false;
        }
        for (let i = 0; i < dramaStems.length; i++) {
            if (k.indexOf(dramaStems[i]) !== -1) { stemHit = true; break; }
        }
        for (let i = 0; i < dramaSupport.length; i++) {
            if (k.indexOf(dramaSupport[i]) !== -1) { supportHit = true; break; }
        }
        let v = obj[key];
        if (typeof v === "string") {
            if (v.indexOf("播放全集") !== -1) playAllHit = true;
            if (v.indexOf("短剧") !== -1 || v.indexOf("全集") !== -1) dramaTextHit = true;
        }
    }
    // v26：「播放全集」单独出现不删（听书数据也可能带），必须有短剧/集数字段佐证
    if (playAllHit && (stemHit || supportHit)) return true;
    if (stemHit && supportHit) return true;
    if (stemHit && dramaTextHit) return true;
    return false;
}

// ---------- 递归净化 ----------
// depth = 0 是响应根对象，不套白名单（根上挂商城入口很正常，不能整段跳过）
function clean(obj, depth) {
    if (obj === null || obj === undefined) return obj;

    if (typeof obj === "object") {
        // 白名单对象：整段原样保留
        if (depth > 0 && isProtected(obj)) return obj;

        if (Array.isArray(obj)) {
            let result = [];
            for (let i = 0; i < obj.length; i++) {
                let item = obj[i];
                if (item === null || item === undefined) continue;
                if (typeof item === "object" && !Array.isArray(item)) {
                    if (isProtected(item)) { result.push(item); continue; }
                    if (isAdObject(item)) continue;
                    if (isDramaCard(item)) continue;
                }
                result.push(clean(item, depth + 1));
            }
            return result;
        }

        let result = {};
        for (let key in obj) {
            if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;
            // 白名单键：整段原样保留（商城列表、小火人数据等）
            if (protectKeyMatch(normalize(key))) {
                result[key] = obj[key];
                continue;
            }
            // 删除明确的广告字段
            if (isAdKey(key)) continue;
            let value = obj[key];
            // 删除明确标记为广告的字段
            if (isAdType(key, value)) continue;
            // 广告开关：关掉（只改布尔开关，不动其它数据）
            let k = normalize(key);
            if ((k === "showad" || k === "hasad" || k === "needad" || k === "showads" || k === "hasads") && value === true) {
                result[key] = false;
                continue;
            }
            // 值本身就是广告对象：整段删掉（白名单对象除外）
            if (value !== null && typeof value === "object" && !Array.isArray(value)) {
                if (!isProtected(value) && isAdObject(value)) continue;
                if (!isProtected(value) && isDramaCard(value)) continue;
            }
            result[key] = clean(value, depth + 1);
        }
        return result;
    }

    return obj;
}

// ---------- v23 音频直通：听书 playinfo 响应原样返回 ----------
// 听书音频地址来自 reading.snssdk.com/reading/reader/audio/playinfo/，
// 响应 data[0].main_url 就是音频文件地址。音频条目可能带 ad_id / ad_url
//（听书的音频广告机制），v22 的 isAdObject 会把整个条目连同 main_url
// 一起删掉，data 变空数组，听书就拿不到音频地址。
// 音频接口不返回阅读页广告，不需要清洗，直接放行。
var reqUrl = (typeof $request !== "undefined" && $request && $request.url) ? $request.url : "";
var isAudio = reqUrl.indexOf("/reader/audio/") !== -1;
// v25：阅读上下文（章节内容 / 阅读器接口），短剧推广卡只在这里删
isReaderCtx = /reader|chapter|content/.test(reqUrl);

try {
    if (!isAudio && typeof body === "string" && body.length > 0 && body.length <= 10 * 1024 * 1024) {
        // v22：没有广告特征的响应直接放行，不解析、不改写
        if (hasAdHint(body, isReaderCtx)) {
            // v22：保护 16 位以上大 ID（book_id / chapter_id / comment_id），
            // 先包成占位字符串，改完再原样还原，避免 JSON.parse 精度丢失
            let guarded = body.replace(/("[^"\\]*(?:\\.[^"\\]*)*"\s*:\s*)(-?\d{16,})(?=\s*[,}\]])/g, '$1"__BIGNUM__$2"');
            let json = JSON.parse(guarded);
            json = clean(json, 0);
            body = JSON.stringify(json).replace(/"__BIGNUM__(-?\d{16,})"/g, "$1");
        }
    }
} catch (e) {
    // 非 JSON 或解析失败时保留原始响应
}

$done({ body });
