// Glacier
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Glacier","shape":"cone","seconds":28,"base":"#020a18","layers":[{"type":"gradient","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"normal","colors":{"a":"#03183a","b":"#0a3a6a"},"p":{}},{"type":"aurora","start":0,"end":1,"fade":0.04,"opacity":0.85,"blend":"add","colors":{"a":"#bfefff","b":"#6ac8ff","c":"#ffffff"},"p":{"curtains":2,"reach":9,"speed":2,"rays":3}},{"type":"mist","start":0,"end":1,"fade":0.04,"opacity":0.5,"blend":"normal","colors":{"a":"#ffffff","b":"#9ad0ff"},"p":{"size":6,"amount":4,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
