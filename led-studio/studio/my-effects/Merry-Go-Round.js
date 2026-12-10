// Merry-Go-Round
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Merry-Go-Round","shape":"cone","seconds":12,"base":"#000000","layers":[{"type":"preset-merry-go-round","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#ff1420","b":"#10c838","c":"#ffb820","d":"#f0f6ff"},"p":{"rings":7,"tail":6}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
