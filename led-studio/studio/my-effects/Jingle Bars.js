// Jingle Bars
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Jingle Bars","shape":"cone","seconds":8,"base":"#000000","layers":[{"type":"preset-jingle-bars","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#10d030","b":"#ffd020","c":"#ff1810"},"p":{"bars":10,"beats":16}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
