// Easter Pastels
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Easter Pastels","shape":"cone","seconds":16,"base":"#101010","layers":[{"type":"bands","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ffd1e8","b":"#c8f0ff"},"p":{"count":3,"way":0,"soft":8,"speed":2}},{"type":"confetti","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#fff3a0","b":"#c8ffd4","c":"#e0c8ff","d":"#ffffff"},"p":{"amount":5,"speed":3,"sharp":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
