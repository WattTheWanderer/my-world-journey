// MY WORLD JOURNEY - 地図・国マスタ生成スクリプト
//
// 使い方:  cd tools && npm install && npm run build
// 出力:    ../js/world-data.js   (国・地域マスタ。各国の中心座標と大きさを含む)
//          ../js/world-geo.js    (全国・地域の形状。経緯度のTopoJSON)
//          ../js/vendor/geo-lib.js (描画用ライブラリ: d3-geo / topojson-client / qrcode-generator を1ファイルにまとめたもの)
//          ../css/fonts/TwemojiCountryFlags.woff2 (Windowsでも国旗を表示するためのフォント)
//
// データ出典
//  - 地図形状: Natural Earth (パブリックドメイン) を world-atlas(ISC) 経由で利用
//  - 国・地域マスタ: mledoze/countries (ODbL) を world-countries 経由で利用
//  - 国旗フォント: Twemoji Country Flags (country-flag-emoji-polyfill, MIT / Twemoji graphics CC-BY 4.0)

import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { merge } from "topojson-client";
import { presimplify, simplify, quantile } from "topojson-simplify";
import { geoArea, geoBounds, geoCentroid } from "d3-geo";
import { topology } from "topojson-server";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const topo = JSON.parse(readFileSync(require.resolve("world-atlas/countries-50m.json"), "utf8"));
const wc = require("world-countries");

// 簡略化(見た目に影響しない範囲で、データ量を抑える)
const SIMPLIFY_QUANTILE = Number(process.env.SIMPLIFY_QUANTILE ?? 0.25);
const pre = presimplify(topo);
const weights = [];
// 全ての弧の重みを集めて分位点でしきい値を決める
for (const arc of pre.arcs) for (const p of arc) if (p[2] !== Infinity) weights.push(p[2]);
weights.sort((a, b) => a - b);
const minWeight = quantile(pre, SIMPLIFY_QUANTILE);
const simplified = simplify(pre, minWeight);

// 形状の取得。同じ数値コードを持つ形状(例: オーストラリアと Ashmore and Cartier Is.)は1つの国として統合する。
// 簡略化済みデータ(大きな国向け)と、元の50mデータ(小さな国向け)の両方から取り出せるようにする
function shapeSource(t) {
  const geoms = t.objects.countries.geometries;
  const byId = new Map();
  for (const g of geoms) {
    if (!g.id) continue;
    if (!byId.has(g.id)) byId.set(g.id, []);
    byId.get(g.id).push(g);
  }
  const byName = new Map(geoms.map((g) => [g.properties.name, g]));
  return (ccn3, code) => {
    if (code === "XK") return merge(t, [byName.get("Kosovo")]);
    if (code === "SO") return merge(t, [...byId.get("706"), byName.get("Somaliland")]);
    if (code === "CY") return merge(t, [...byId.get("196"), byName.get("N. Cyprus")]);
    const gs = byId.get(ccn3);
    if (!gs) return null;
    return merge(t, gs);
  };
}
const shapeSimple = shapeSource(simplified);
const shapeFull = shapeSource(topo);

// ---------------------------------------------------------------- 国・地域マスタ
const EXCLUDE = new Set(["BV", "HM", "UM"]); // 無人島・統計用の区分は除外

const NAME_JA = {
  AE: "アラブ首長国連邦",
  US: "アメリカ合衆国",
  KN: "セントクリストファー・ネーヴィス",
  TW: "台湾",
  CF: "中央アフリカ共和国",
  FM: "ミクロネシア連邦",
  BQ: "ボネール・シントユースタティウス・サバ",
  AX: "オーランド諸島",
  SH: "セントヘレナ・アセンション・トリスタンダクーニャ",
  SJ: "スバールバル・ヤンマイエン",
  PM: "サンピエール・ミクロン",
  MF: "サン・マルタン(仏領)",
  SX: "シント・マールテン(蘭領)",
  AQ: "南極",
  VA: "バチカン市国",
  GS: "サウスジョージア・サウスサンドウィッチ諸島",
  IO: "イギリス領インド洋地域",
  TF: "フランス領南方・南極地域",
  DO: "ドミニカ共和国",
  DM: "ドミニカ国",
  VG: "イギリス領ヴァージン諸島",
  VI: "アメリカ領ヴァージン諸島",
  TL: "東ティモール",
  MK: "北マケドニア",
  LA: "ラオス",
  MM: "ミャンマー",
  KP: "北朝鮮",
  KR: "韓国",
  GB: "イギリス",
  CZ: "チェコ",
  SZ: "エスワティニ",
  TR: "トルコ",
  CV: "カーボベルデ",
  ST: "サントメ・プリンシペ",
};

// 読み(並び替え用)。名前の先頭が仮名でないものだけ指定が必要
const YOMI = {
  日本: "にほん",
  中国: "ちゅうごく",
  韓国: "かんこく",
  北朝鮮: "きたちょうせん",
  台湾: "たいわん",
  香港: "ほんこん",
  東ティモール: "ひがしてぃもーる",
  北マケドニア: "きたまけどにあ",
  南スーダン: "みなみすーだん",
  南アフリカ: "みなみあふりか",
  中央アフリカ共和国: "ちゅうおうあふりかきょうわこく",
  赤道ギニア: "せきどうぎにあ",
  西サハラ: "にしさはら",
  北マリアナ諸島: "きたまりあなしょとう",
  南極: "なんきょく",
};

const kataToHira = (s) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const isKana = (ch) => /[\u3041-\u3096\u30a1-\u30fa]/.test(ch);

function continentOf(c) {
  switch (c.region) {
    case "Africa": return "AF";
    case "Asia": return "AS";
    case "Europe": return "EU";
    case "Oceania": return "OC";
    case "Antarctic": return "AN";
    case "Americas": return c.subregion === "South America" ? "SA" : "NA";
    default: throw new Error("unknown region " + c.region + " for " + c.cca2);
  }
}

const OBSERVERS = new Set(["VA", "PS"]); // 国連オブザーバー国家(「国」として扱う)

// world-countries の Kosovo は ccn3 が空。そのまま利用する
const masters = wc
  .filter((c) => !EXCLUDE.has(c.cca2))
  .map((c) => {
    const isUN = c.unMember && c.cca2 !== "VA"; // world-countries はバチカンを加盟国扱いしているため補正
    const isCountry = isUN || OBSERVERS.has(c.cca2);
    const nameJa = NAME_JA[c.cca2] ?? c.translations?.jpn?.common ?? c.name.common;
    let yomi;
    if (isKana(nameJa[0])) yomi = kataToHira(nameJa);
    else if (YOMI[nameJa]) yomi = YOMI[nameJa];
    else throw new Error("読みが未定義: " + c.cca2 + " " + nameJa);
    return {
      id: c.cca2,
      n: nameJa,
      e: c.name.common,
      k: isCountry ? "c" : "r",
      ob: OBSERVERS.has(c.cca2) ? 1 : 0,
      c: continentOf(c),
      y: yomi,
      f: c.flag,
      ccn3: c.ccn3,
      ll: c.latlng,
    };
  });

const nUN = masters.filter((m) => m.k === "c" && !m.ob).length;
if (nUN !== 193) throw new Error("国連加盟国が193になりません: " + nUN);
const ids = new Set(masters.map((m) => m.id));
if (ids.size !== masters.length) throw new Error("IDが重複しています");

// ---------------------------------------------------------------- 形状(経緯度のまま保持)
// 本土より小さな島も、面積がごく小さいものを除いて残す(地球儀で拡大したときに見えるように)
const MIN_PART_AREA = 2e-7; // 簡略化データ: 球面上の面積(ステラジアン)。約8km^2
const MIN_PART_AREA_SMALL = 2e-8; // 小さな国(元データ): 約1km^2
const SMALL_DEG = 4; // 本土の大きさがこれ未満(度)の国は、簡略化せず元データを使う

function polygonsOf(geo) {
  if (!geo) return [];
  if (geo.type === "Polygon") return [geo.coordinates];
  if (geo.type === "MultiPolygon") return geo.coordinates;
  return [];
}

const r2 = (n) => Math.round(n * 100) / 100;
const wrap = (lon) => ((((lon + 180) % 360) + 360) % 360) - 180;

function analyze(geo) {
  const polys = polygonsOf(geo)
    .filter((coords) => coords.length && coords.every((ring) => ring && ring.length >= 4))
    .map((coords) => {
      const g = { type: "Polygon", coordinates: coords };
      const a = geoArea(g);
      return { coords, g, area: Number.isFinite(a) ? a : 0 };
    })
    .filter((p) => p.area > 0);
  polys.sort((a, b) => b.area - a.area);
  if (!polys.length) return { polys, size: 0 };
  const [[w, s], [e, n]] = geoBounds(polys[0].g);
  const lonSpan = e >= w ? e - w : e + 360 - w; // 日付変更線をまたぐ場合
  const size = Math.max(lonSpan * Math.cos((((s + n) / 2) * Math.PI) / 180), n - s);
  return { polys, size };
}

const entities = [];
const features = [];
for (const m of masters) {
  let { polys, size } = analyze(shapeSimple(m.ccn3, m.id));
  let minPart = MIN_PART_AREA;
  if (!polys.length || size < SMALL_DEG) {
    const full = analyze(shapeFull(m.ccn3, m.id));
    if (full.polys.length) { polys = full.polys; size = full.size; minPart = MIN_PART_AREA_SMALL; }
  }
  let center;
  if (polys.length) {
    const main = polys[0];
    const kept = polys.filter((p, i) => i === 0 || p.area >= minPart);
    features.push({
      type: "Feature",
      id: m.id,
      properties: {},
      geometry: { type: "MultiPolygon", coordinates: kept.map((p) => p.coords) },
    });
    const c = geoCentroid(main.g);
    center = [r2(c[0]), r2(c[1])];
  } else if (m.ll && m.ll.length === 2) {
    center = [r2(wrap(m.ll[1])), r2(m.ll[0])]; // 形状が無い地域は点で表示する
    size = 0;
  } else {
    throw new Error("位置情報がありません: " + m.id);
  }
  entities.push({
    id: m.id, n: m.n, e: m.e, k: m.k, ob: m.ob, c: m.c, y: m.y, f: m.f,
    g: center, z: r2(size), h: polys.length ? 1 : 0,
  });
}
entities.sort((a, b) => a.y.localeCompare(b.y, "ja") || a.id.localeCompare(b.id));

// TopoJSON化(国境の共有・量子化でデータ量を抑える)
const topo2 = topology({ e: { type: "FeatureCollection", features } }, 1e5);

mkdirSync(join(root, "js", "vendor"), { recursive: true });
writeFileSync(
  join(root, "js", "world-data.js"),
  "/* 自動生成ファイル: tools/build-data.mjs  (編集しないでください)\n" +
    " * 国・地域マスタ: mledoze/countries (ODbL)。g=中心[経度,緯度], z=大きさ(度), h=形状の有無 */\n" +
    "window.MWJ_WORLD = " + JSON.stringify({ v: 2, entities }) + ";\n"
);
writeFileSync(
  join(root, "js", "world-geo.js"),
  "/* 自動生成ファイル: tools/build-data.mjs  (編集しないでください)\n" +
    " * 形状: Natural Earth(パブリックドメイン)。経緯度のTopoJSON。id は国・地域のISOコード */\n" +
    "window.MWJ_GEO = " + JSON.stringify(topo2) + ";\n"
);

// 描画ライブラリ(d3-geo, topojson-client, qrcode-generator)を1ファイルにまとめる
await build({
  entryPoints: [join(here, "lib-entry.js")],
  bundle: true,
  minify: true,
  format: "iife",
  globalName: "MWJLib",
  legalComments: "inline",
  target: ["es2019"],
  outfile: join(root, "js", "vendor", "geo-lib.js"),
  banner: { js: "/* d3-geo (ISC, Mike Bostock), topojson-client (ISC), qrcode-generator (MIT, Kazuhiko Arase) を同梱 */" },
});

// 国旗フォント
mkdirSync(join(root, "css", "fonts"), { recursive: true });
copyFileSync(
  require.resolve("country-flag-emoji-polyfill/dist/TwemojiCountryFlags.woff2"),
  join(root, "css", "fonts", "TwemojiCountryFlags.woff2")
);

// ---------------------------------------------------------------- レポート
const bytes = (f) => readFileSync(join(root, f)).length;
console.log(
  JSON.stringify({
    国: entities.filter((e) => e.k === "c").length,
    国連加盟: nUN,
    地域: entities.filter((e) => e.k === "r").length,
    形状あり: features.length,
    形状なし: entities.filter((e) => !e.h).map((e) => e.id),
    arcs: topo2.arcs.length,
    "world-data.js": bytes("js/world-data.js"),
    "world-geo.js": bytes("js/world-geo.js"),
    "geo-lib.js": bytes("js/vendor/geo-lib.js"),
  }, null, 1)
);
