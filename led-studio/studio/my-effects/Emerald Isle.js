// Emerald Isle
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Emerald Isle","shape":"cone","seconds":18,"base":"#011a08","layers":[{"type":"plasma","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#00a03a","b":"#0a5c1a"},"p":{"scale":3,"speed":2}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffd76a","b":"#ffffff"},"p":{"amount":4,"speed":4}},{"type":"rings","start":0,"end":1,"fade":0.04,"opacity":0.35,"blend":"add","colors":{"a":"#b6ff9a"},"p":{"count":2,"thick":3,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
