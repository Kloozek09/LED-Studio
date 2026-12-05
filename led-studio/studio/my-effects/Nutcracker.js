// Nutcracker
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Nutcracker","shape":"cone","seconds":16,"base":"#100008","layers":[{"type":"plaid","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#c8001e","b":"#0a2a8c"},"p":{"count":4,"width":5,"speed":2}},{"type":"rings","start":0,"end":1,"fade":0.04,"opacity":0.8,"blend":"add","colors":{"a":"#ffc21a"},"p":{"count":3,"thick":2,"speed":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
