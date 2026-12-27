import { shotContacts, type ContactInput } from "./shot-contacts";
self.onmessage = ({ data }: MessageEvent<ContactInput>) => self.postMessage(shotContacts(data));
