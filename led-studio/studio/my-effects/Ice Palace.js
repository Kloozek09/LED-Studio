// Ice Palace
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Ice Palace","shape":"cone","seconds":18,"base":"#000a1e","layers":[{"type":"plasma","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#bfefff","b":"#1a5cff"},"p":{"scale":3,"speed":3,"contrast":4}},{"type":"helix","start":0,"end":1,"fade":0.04,"opacity":0.8,"blend":"add","colors":{"a":"#ffffff","b":"#dff6ff"},"p":{"turns":3,"width":3,"speed":3,"cross":true}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#ffffff"},"p":{"amount":3,"sharp":8}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
