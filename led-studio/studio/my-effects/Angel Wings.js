// Angel Wings
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Angel Wings","shape":"cone","seconds":16,"base":"#0a0a14","layers":[{"type":"wave","start":0,"end":1,"fade":0.04,"opacity":0.85,"blend":"normal","colors":{"a":"#fff7e0"},"p":{"waves":2,"height":6,"level":5,"thick":6,"speed":3,"fill":true}},{"type":"sweep","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffd98a"},"p":{"way":0,"width":6,"speed":3}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#ffe9b0"},"p":{"amount":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
