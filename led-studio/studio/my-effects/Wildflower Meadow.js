// Wildflower Meadow
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Wildflower Meadow","shape":"cone","seconds":18,"base":"#0a3a0a","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#0a5c14","b":"#6ad03a"},"p":{}},{"type":"confetti","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ff5cb0","b":"#ffe03a","c":"#ffffff","d":"#b06aff"},"p":{"amount":6,"speed":2,"sharp":2}},{"type":"wave","start":0,"end":1,"fade":0.04,"opacity":0.4,"blend":"add","colors":{"a":"#d8ff8a"},"p":{"waves":3,"height":2,"level":8,"thick":3,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
