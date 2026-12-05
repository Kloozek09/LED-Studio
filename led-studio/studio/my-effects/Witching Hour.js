// Witching Hour
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Witching Hour","shape":"cone","seconds":18,"base":"#0a0214","layers":[{"type":"plasma","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#5a0aa0","b":"#0a6a2a"},"p":{"scale":3,"speed":3,"contrast":6}},{"type":"confetti","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#7aff3a","b":"#b46aff","c":"#ff7a00","d":"#7aff3a"},"p":{"amount":2,"speed":3}},{"type":"lightning","start":0,"end":1,"fade":0.04,"opacity":0.5,"blend":"add","colors":{"a":"#d9c8ff"},"p":{"strikes":1,"reach":9}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
