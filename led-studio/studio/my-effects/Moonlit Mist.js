// Moonlit Mist
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Moonlit Mist","shape":"cone","seconds":30,"base":"#03061a","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#040a2a","b":"#0c1a4a"},"p":{}},{"type":"mist","start":0,"end":1,"fade":0.04,"opacity":0.8,"blend":"normal","colors":{"a":"#cfe0ff","b":"#6a86c8"},"p":{"size":7,"amount":5,"speed":2}},{"type":"glows","start":0,"end":1,"fade":0.04,"opacity":0.35,"blend":"add","colors":{"a":"#ffffff","b":"#cfe0ff"},"p":{"count":4,"size":7,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
