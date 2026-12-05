// New Year Countdown
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"New Year Countdown","shape":"cone","seconds":16,"base":"#03031a","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#0a0a4a","b":"#2a0a4a"},"p":{}},{"type":"fireworks","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffd21a","b":"#e6e6ff"},"p":{"bursts":12,"size":8,"glitter":7}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffe9a8","b":"#ffffff"},"p":{"amount":4}},{"type":"rings","start":0,"end":1,"fade":0.04,"opacity":0.7,"blend":"add","colors":{"a":"#ffd21a"},"p":{"count":2,"thick":3,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
