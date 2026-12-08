// Aurora Borealis
// Made with the Effect Wizard in LED Studio. Open it there to change it.
var composition = {"name":"Aurora Borealis","shape":"cone","seconds":30,"base":"#01040f","layers":[{"type":"mist","start":0,"end":1,"fade":0.04,"opacity":0.7,"blend":"normal","colors":{"a":"#0a2a5c","b":"#04103a"},"p":{"size":8,"amount":8,"speed":1}},{"type":"aurora","start":0,"end":1,"fade":0.04,"opacity":1,"blend":"add","colors":{"a":"#2aff8a","b":"#2ad4ff","c":"#a04aff"},"p":{"curtains":3,"reach":8,"speed":2,"rays":5}},{"type":"sparkle","start":0,"end":1,"fade":0.04,"opacity":0.8,"blend":"add","colors":{"a":"#ffffff","b":"#cfe0ff"},"p":{"amount":1,"speed":2}}]};
var settings = Compose.settings(composition);
var createAnimation = function (settings) { return Compose.animation(composition, settings); };
