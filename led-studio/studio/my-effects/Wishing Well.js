// Wishing Well
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Wishing Well","shape":"cone","seconds":20,"base":"#02060f","layers":[{"type":"sparkle","start":0,"end":1,"fade":0,"opacity":0.4,"blend":"normal","colors":{"a":"#ffffff","b":"#ffe9b0"},"p":{"amount":2,"speed":3,"sharp":7}},{"type":"splash","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#0aa6a0","b":"#ffc84a","c":"#eafff6"},"p":{"level":5,"drops":6,"splash":7}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
