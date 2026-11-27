
/*
 * FQNovel Smart Clean v20
 * 番茄小说精准广告净化
 * 重点：10页插入广告、阅读页广告、章末广告
 * 原则：不误删正常阅读数据
 */

let body = $response.body;

// 规范化字段名：兼容下划线、横线及驼峰
function normalize(key) {
    return String(key)
        .replace(/[_-]/g, "")
        .toLowerCase();
}

// 明确的广告字段
const adKeys = new Set([
    "ad",
    "ads",
    "adinfo",
    "adlist",
    "addata",
    "aditems",
    "aditem",
    "adcontent",
    "adunit",
    "adslot",
    "adslots",
    "admaterials",
    "admaterial",
    "adconfig",
    "adrequest",
    "adresponse",
    "admodel",
    "adstrategy",
    "adresult",
    "advert",
    "advertinfo",
    "advertisement",
    "advertisements",
    "advertising",
    "banner",
    "bannerlist",
    "promotion",
    "promotions",
    "commercial",
    "commercials",
    "insertad",
    "insertads",
    "flowad",
    "flowads",
    "flowadlist",
    "readerad",
    "readerads",
    "readeradlist",
    "chapterad",
    "chapterads",
    "chapteradlist",
    "rewardad",
    "rewardads",
    "splashad",
    "splashads",
    "interstitialad",
    "interstitialads",
    "adid",
    "adtype",
    "adsource",
    "admaterialid",
    "adpackage",
    "adtrackurl",
    "adclickurl"
]);

// 明确的广告对象标识
const adMarkerKeys = new Set([
    "adid",
    "creativeid",
    "adtype",
    "adslotid",
    "admaterialid",
    "adsource",
    "adclickurl",
    "adtrackurl",
    "advertiserid",
    "isadvertisement",
    "isad"
]);

// 判断字段是否为广告字段
function isAdKey(key) {
    let k = normalize(key);

    if (adKeys.has(k)) return true;

    // 识别常见广告复合字段
    if (/^(reader|chapter|flow|insert|splash|reward|interstitial)ad(s|info|list|data|item)?$/.test(k)) {
        return true;
    }

    return false;
}

// 判断字段值是否明确表示广告
function isAdType(key, value) {
    let k = normalize(key);

    if (k === "isad" || k === "isadvertisement") {
        return value === true || value === 1 || value === "1";
    }

    if (
        k === "type" ||
        k === "itemtype" ||
        k === "cardtype" ||
        k === "contenttype" ||
        k === "schematype"
    ) {
        if (typeof value === "string") {
            return /^(ad|ads|advert|advertisement|advertising|banner_ad|insert_ad|flow_ad)$/i.test(value.trim());
        }
    }

    return false;
}

// 判断对象是否为明确的广告对象
function isAdObject(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
        return false;
    }

    for (let key in obj) {
        if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;

        let k = normalize(key);
        let value = obj[key];

        if (isAdType(key, value)) return true;

        if (adMarkerKeys.has(k)) {
            if (k === "isad" || k === "isadvertisement") {
                continue;
            }

            if (value !== null && value !== "" && value !== false && value !== 0) {
                return true;
            }
        }
    }

    return false;
}

// 递归净化 JSON
function clean(obj) {
    if (obj === null || obj === undefined) return obj;

    // 处理数组
    if (Array.isArray(obj)) {
        let result = [];

        for (let item of obj) {
            if (item === null || item === undefined) continue;

            // 只过滤能够明确识别的广告对象
            if (isAdObject(item)) continue;

            result.push(clean(item));
        }

        return result;
    }

    // 处理对象
    if (typeof obj === "object") {
        let result = {};

        for (let key in obj) {
            if (!Object.prototype.hasOwnProperty.call(obj, key)) continue;

            // 删除明确的广告字段
            if (isAdKey(key)) continue;

            let value = obj[key];

            // 删除明确标记为广告的字段
            if (isAdType(key, value)) continue;

            // 递归处理嵌套数据
            result[key] = clean(value);
        }

        return result;
    }

    return obj;
}

try {
    if (typeof body === "string" && body.length > 0) {
        let json = JSON.parse(body);

        // 不再只处理 data，递归处理整个响应结构
        json = clean(json);

        body = JSON.stringify(json);
    }
} catch (e) {
    // 非 JSON 或解析失败时保留原始响应
}

$done({ body });
