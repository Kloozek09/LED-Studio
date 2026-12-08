// Velvet Night
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Velvet Night","shape":"cone","seconds":30,"base":"#05000f","layers":[{"type":"swirl","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#5a1a8c","b":"#14148a","c":"#8c1446"},"p":{"arms":1,"twist":4,"speed":1,"soft":10}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":0.8,"blend":"add","colors":{"a":"#ffd76a","b":"#ffffff"},"p":{"amount":2,"speed":2,"sharp":8}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
