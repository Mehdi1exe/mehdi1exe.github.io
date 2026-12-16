/*
 * Worker für Stockfish.js (nmrugg, GPL v3). app.js übergibt im #Hash die Adresse der .wasm-Datei
 * (Version wird automatisch bei jsDelivr gefunden). Die zugehörige .js-Datei liegt daneben.
 */
var wasmUrl = decodeURIComponent(self.location.hash.slice(1));
var jsUrl = wasmUrl.replace(/\.wasm$/, '.js');
var Module = {
  locateFile: function (p) { return /\.wasm$/.test(p) ? wasmUrl : p; }
};
try {                       // WASM-Datei vorab laden und der Engine direkt übergeben
  var x = new XMLHttpRequest();
  x.open('GET', wasmUrl, false); x.responseType = 'arraybuffer'; x.send();
  if (x.status === 200) Module.wasmBinary = x.response;
} catch (e) {}
importScripts(jsUrl);
