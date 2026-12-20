// ブラウザ向けライブラリのエントリ(npm run build で js/vendor/geo-lib.js にまとめられる)
export { geoOrthographic, geoEqualEarth, geoPath, geoGraticule, geoDistance } from "d3-geo";
export { feature } from "topojson-client";
import qrcode from "qrcode-generator";
export { qrcode };
