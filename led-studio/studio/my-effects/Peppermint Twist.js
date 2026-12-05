// Peppermint Twist
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Peppermint Twist","shape":"cone","seconds":12,"base":"#000000","layers":[{"type":"stripes","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ff0018","b":"#ffffff"},"p":{"count":6,"twist":2,"soft":2,"speed":5}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#ffe9b0"},"p":{"amount":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
