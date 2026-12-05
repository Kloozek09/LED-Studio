// Lighthouse
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Lighthouse","shape":"cone","seconds":16,"base":"#020a1e","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#020a1e","b":"#061a3c"},"p":{}},{"type":"wave","start":0,"end":1,"fade":0.04,"opacity":0.8,"blend":"normal","colors":{"a":"#1a6aa0"},"p":{"waves":3,"height":3,"level":1,"thick":4,"speed":3,"fill":true}},{"type":"sweep","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#fff6d0"},"p":{"way":2,"width":6,"speed":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
