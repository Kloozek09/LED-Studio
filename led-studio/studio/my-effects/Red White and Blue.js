// Red White and Blue
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Red White and Blue","shape":"cone","seconds":14,"base":"#000000","layers":[{"type":"tricolor","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#c8001e","b":"#ffffff","c":"#0a2aa0"},"p":{"way":0,"repeat":1,"soft":2,"speed":2}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#ffe9b0"},"p":{"amount":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
