// Peacock
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Peacock","shape":"cone","seconds":26,"base":"#000a14","layers":[{"type":"swirl","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#00a0a0","b":"#1a3ad4","c":"#0a8a4a"},"p":{"arms":3,"twist":6,"speed":2,"soft":8}},{"type":"ribbons","start":0,"end":1,"fade":0.04,"opacity":0.7,"blend":"add","colors":{"a":"#ffd76a","b":"#fff0c8"},"p":{"count":2,"waves":3,"width":2,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
