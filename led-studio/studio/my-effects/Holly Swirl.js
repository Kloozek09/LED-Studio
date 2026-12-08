// Holly Swirl
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Holly Swirl","shape":"cone","seconds":24,"base":"#020a04","layers":[{"type":"swirl","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#c8101e","b":"#0a8a3a","c":"#fff4ec"},"p":{"arms":3,"twist":5,"speed":2,"soft":6}},{"type":"aurora","start":0,"end":1,"fade":0.04,"opacity":0.35,"blend":"add","colors":{"a":"#ffd76a","b":"#fff0c8","c":"#ffffff"},"p":{"curtains":2,"reach":6,"speed":2,"rays":6}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
