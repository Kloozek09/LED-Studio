// Thunderhead
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Thunderhead","shape":"cone","seconds":20,"base":"#02040c","layers":[{"type":"plasma","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#0e1a48","b":"#3a4470"},"p":{"scale":2,"speed":2}},{"type":"rain","start":0,"end":1,"fade":0.04,"opacity":0.8,"blend":"add","colors":{"a":"#6f9cff"},"p":{"amount":6,"speed":7,"length":5}},{"type":"lightning","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#dfe8ff"},"p":{"strikes":3,"reach":7}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
