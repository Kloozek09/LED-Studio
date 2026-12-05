// Sweetheart
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Sweetheart","shape":"cone","seconds":16,"base":"#2a0010","layers":[{"type":"plasma","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#ff5c9a","b":"#b3003c"},"p":{"scale":2,"speed":3}},{"type":"heartbeat","start":0,"end":1,"fade":0.04,"opacity":0.35,"blend":"add","colors":{"a":"#ffffff"},"p":{"rate":4,"low":0,"spread":5}},{"type":"confetti","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#ffffff","b":"#ffb3d1","c":"#ff6aa8","d":"#ffd9e8"},"p":{"amount":3}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
