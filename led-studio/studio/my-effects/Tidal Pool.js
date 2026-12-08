// Tidal Pool
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Tidal Pool","shape":"cone","seconds":28,"base":"#01101c","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#012a3a","b":"#04506a"},"p":{}},{"type":"caustics","start":0,"end":1,"fade":0.04,"opacity":0.6,"blend":"add","colors":{"a":"#7af0ff","b":"#000000"},"p":{"scale":2,"speed":2,"sharp":7}},{"type":"glows","start":0,"end":1,"fade":0.04,"opacity":0.5,"blend":"add","colors":{"a":"#2affc8","b":"#2a9aff"},"p":{"count":6,"size":5,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
