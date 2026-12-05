// Daybreak
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Daybreak","shape":"cone","seconds":24,"base":"#0a0a3a","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#0a0a3a","b":"#1a0a4a"},"p":{}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#cfe0ff"},"p":{"amount":2}},{"type":"fill","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ff8a2a"},"p":{"way":0,"times":1,"soft":9}},{"type":"fill","start":0.18,"end":0.82,"fade":0.2,"opacity":0.6,"blend":"normal","colors":{"a":"#ffe9a0"},"p":{"way":0,"times":1,"soft":9}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
