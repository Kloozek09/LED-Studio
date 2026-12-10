// Heavenly Light
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Heavenly Light","shape":"cone","seconds":16,"base":"#000000","layers":[{"type":"preset-heavenly-light","start":0,"end":1,"fade":0,"opacity":1,"blend":"normal","colors":{"a":"#fff0c8","b":"#0a1040"},"p":{"rays":6,"pulses":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
