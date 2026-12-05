// Gene Splice
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Gene Splice","shape":"cone","seconds":14,"base":"#020a14","layers":[{"type":"helix","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#00e0ff","b":"#ff2aa0"},"p":{"turns":3,"width":4,"speed":4,"cross":true}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#ffffff"},"p":{"amount":1}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
