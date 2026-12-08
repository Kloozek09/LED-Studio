// Sunrise Haze
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Sunrise Haze","shape":"cone","seconds":30,"base":"#1a0810","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ff6a3a","b":"#5a2a8a"},"p":{}},{"type":"mist","start":0,"end":1,"fade":0.04,"opacity":0.75,"blend":"normal","colors":{"a":"#ffd27a","b":"#ff8a5a"},"p":{"size":8,"amount":6,"speed":2}},{"type":"glows","start":0,"end":1,"fade":0.04,"opacity":0.4,"blend":"add","colors":{"a":"#fff0c8","b":"#ffb86a"},"p":{"count":5,"size":8,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
