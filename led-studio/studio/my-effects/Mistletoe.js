// Mistletoe
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Mistletoe","shape":"cone","seconds":16,"base":"#012a0c","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#014d18","b":"#0a7a2a"},"p":{}},{"type":"bulbs","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ffffff","b":"#ff1a1a","c":"#ffffff","d":"#ff1a1a"},"p":{"every":6,"twinkle":5}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#eaffea","b":"#ffffff"},"p":{"amount":1}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
