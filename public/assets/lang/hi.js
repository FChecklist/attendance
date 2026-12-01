// Hindi (हिन्दी) for the Attendance pages and the messages the server builds for them.
// Keys are the exact English sentences; anything missing is shown in English (public/assets/i18n.js), never a key and never HTML (the text goes into text nodes).
// Lines carried over word for word from the Voter List file public/assets/lang/hi.js (branch split-source) are first. The lines written for Attendance come after them, in the block
// 'NEEDS NATIVE REVIEW (version 0.15.0)' below; they are also listed in docs/HINDI-NEW.md. NO line of this file has been read by a native Hindi reader yet: the Voter List file's own note
// said the same of its file. No consent line has a Hindi entry, by the owner's rule: the two notice lines under Mark present stay in English.
(window.VL_LANGS = window.VL_LANGS || {}).hi = {
  name: "हिन्दी",
  tag: "hi-IN",
  words: {
    // ---- carried over from the Voter List file, word for word
    // NEEDS NATIVE REVIEW (version 0.3.3, carried over from the Voter List file: the lines it added then that Attendance still shows)
    //   1. "This e-mail ID has already marked one person present in this session. An e-mail ID counts as one person, even on more than one flat. To mark someone else, please ask the Organizer or a co-organizer."
    //   2. "This session was closed at the same moment."
    //   3. "This session is already closed."
    //   4. "Several codes were sent to this e-mail ID already. Please check the inbox (and the spam folder), or try again in an hour."
    //   5. "This e-mail ID has had all its codes for today. Please try again tomorrow."
    //   6. "Someone else changed this at the same moment. Please look again and try once more."
    //   7. "Please do not write phone numbers or e-mail IDs in the title."
    //   8. "Please do not write phone numbers or e-mail IDs in the place."
    //   9. "Please do not write phone numbers or e-mail IDs in the name."
    //   10. "We could not find the heading row. The first column should be called 'Flat / House / Member ID' (or 'ID'). Please use the template."
    //   11. "The Excel file is empty."
    //   12. "There is nothing to read. Please choose a file or paste the list."
    //   13. "The heading row was found but there are no people below it."
    //   14. "More than 6000 rows. Please split the list."
    //   15. "This does not look like an Excel (.xlsx) file."
    //   16. "This Excel file has too many parts."
    //   17. "The Excel file is damaged."
    //   18. "This Excel file expands to an unreasonable size."
    //   19. "This Excel file uses a compression this reader does not know."
    //   20. "This Excel file is larger than 8 MB. Please split the list."
    //   21. "The first sheet of the Excel file could not be found."
    //   22. "This file is larger than 3 MB. Please split the list."
    //   23. "A quotation mark was opened and never closed. Please check the file."
    //   24. "India"
    //   25. "Bangladesh"
    //   26. "Bhutan"
    //   27. "Nepal"
    //   28. "Sri Lanka"
    //   29. "Singapore"
    //   30. "United Arab Emirates"
    //   31. "United Kingdom"
    //   32. "United States"
    //   33. "3 of 10"
    //   34. "Limited view: names and e-mail IDs are partly hidden, here and in the downloaded sheet. Only the Organizer sees them in full."
    //   35. "Full view: names and e-mail IDs are shown in full, here and in the downloaded sheet."
    //   36. "This e-mail ID is on more than one flat. It counts as one person, so it can mark one person present in each session. To mark someone else, please ask the Organizer or a co-organizer."
    //   37. "This page could not be opened just now. Nothing was changed. Please try again."
    //   38. "Try again"
    // END NEEDS NATIVE REVIEW
    "The safety box could not open. Please check the connection, or pause any content blocker for this page, then try again.": "सुरक्षा बॉक्स खुल नहीं सका। कृपया कनेक्शन देखिए, या इस पन्ने के लिए कंटेंट ब्लॉकर रोककर फिर कोशिश कीजिए।",
    "Organizer": "आयोजक",
    "Co-organizer": "सह-आयोजक",
    "Cancel": "रद्द करें",
    "Please copy it by hand:": "कृपया इसे हाथ से कॉपी कीजिए:",
    "Many people are saving at the same moment. Nothing was lost; please try again in a few seconds.": "बहुत से लोग एक ही समय सहेज रहे हैं। कुछ भी खोया नहीं है; कृपया कुछ सेकंड बाद फिर कोशिश कीजिए।",
    "Table: scroll sideways to see every column": "तालिका: सभी कॉलम देखने के लिए बगल में खिसकाइए",
    "The e-mail could not be sent. Please try again in a few minutes.": "ई-मेल भेजा नहीं जा सका। कृपया कुछ मिनट बाद फिर कोशिश कीजिए।",
    "This list has been closed and its details erased.": "यह सूची बंद हो चुकी है और इसकी जानकारी मिटा दी गई है।",
    "That e-mail ID could not be read.": "वह ई-मेल आईडी पढ़ी नहीं जा सकी।",
    "This request came from another site.": "यह अनुरोध किसी दूसरी साइट से आया।",
    "That is too large.": "वह बहुत बड़ा है।",
    "The request could not be read.": "अनुरोध पढ़ा नहीं जा सका।",
    "E-mail is not set up on this server yet.": "इस सर्वर पर ई-मेल अभी चालू नहीं है।",
    "Status": "स्थिति",
    "List": "सूची",
    "Open": "खोलें",
    "Change": "बदलें",
    "Skip to the content": "सीधे सामग्री पर जाएँ",
    "Loading…": "खुल रहा है…",
    "Sign out": "साइन आउट करें",
    "Sign in": "साइन इन करें",
    "Copied.": "कॉपी हो गया।",
    "Yes, do it": "हाँ, कर दीजिए",
    "Continue": "आगे बढ़ें",
    "Progress": "प्रगति",
    "Opens after the step above": "ऊपर वाला चरण पूरा होने पर खुलेगा",
    "Step 1. Sign in": "चरण 1. साइन इन",
    "A 6-digit code is on its way to": "6 अंकों का कोड भेजा जा रहा है:",
    "The code": "कोड",
    "Use a different e-mail ID": "दूसरी ई-मेल आईडी इस्तेमाल करें",
    "Please complete the small safety check first, then ask for the code.": "कृपया पहले छोटी सुरक्षा जाँच पूरी कीजिए, फिर कोड माँगिए।",
    "The safety box did not pass. Please try it once more.": "सुरक्षा जाँच पूरी नहीं हुई। कृपया एक बार और कोशिश कीजिए।",
    "Please type a proper e-mail ID.": "कृपया सही ई-मेल आईडी लिखिए।",
    "That code is not right, or it has expired. Please ask for a new one.": "यह कोड सही नहीं है, या इसका समय पूरा हो गया है। कृपया नया कोड माँग लीजिए।",
    "E-mail is taking a short rest. Please try again a little later, or tomorrow.": "ई-मेल थोड़ा आराम कर रहा है। कृपया थोड़ी देर बाद, या कल फिर कोशिश कीजिए।",
    "Please sign in with the code sent to the e-mail ID.": "कृपया ई-मेल आईडी पर आए कोड से साइन इन कीजिए।",
    "Please sign in.": "कृपया साइन इन कीजिए।",
    "The connection dropped. Nothing was changed. Please try again.": "कनेक्शन टूट गया। कुछ भी नहीं बदला है। कृपया फिर कोशिश कीजिए।",
    "Something went wrong.": "कुछ गड़बड़ हो गई।",
    "Name": "नाम",
    "E-mail ID": "ई-मेल आईडी",
    "That file could not be read.": "वह फ़ाइल पढ़ी नहीं जा सकी।",
    "This link is not valid.": "यह लिंक सही नहीं है।",
    "Not found.": "नहीं मिला।",
    "Send a code": "कोड भेजें",
    "We will e-mail a 6-digit code. There is no password.": "हम 6 अंकों का कोड ई-मेल करेंगे। कोई पासवर्ड नहीं है।",
    "If this e-mail ID is set up, a 6-digit code is on its way to": "यदि यह ई-मेल आईडी जुड़ी है, तो 6 अंकों का कोड यहाँ भेजा जा रहा है:",
    ". It works for 10 minutes.": "। यह 10 मिनट तक चलता है।",
    "Attendance": "उपस्थिति",
    "Please type a title of 2 to 80 letters.": "कृपया 2 से 80 अक्षरों का शीर्षक लिखिए।",
    "Please choose how people are checked: in person, online or offline.": "कृपया चुनिए कि लोगों की उपस्थिति कैसे ली जाएगी: सामने आकर, ऑनलाइन या ऑफ़लाइन।",
    "Please pick the date and time again.": "कृपया तारीख़ और समय फिर से चुनिए।",
    "This session is closed. Nobody can be marked now.": "यह सत्र बंद हो चुका है। अब किसी की उपस्थिति दर्ज नहीं हो सकती।",
    "This person is not on the list for this session.": "यह व्यक्ति इस सत्र की सूची में नहीं है।",
    "This person is already marked present.": "इस व्यक्ति की उपस्थिति पहले ही दर्ज हो चुकी है।",
    "This session is not online. Please ask the Organizer or a co-organizer to mark you present.": "यह सत्र ऑनलाइन नहीं है। कृपया आयोजक या सह-आयोजक से उपस्थिति दर्ज करने को कहिए।",
    "This session has not started yet. Please try again 15 minutes before it starts.": "यह सत्र अभी शुरू नहीं हुआ है। कृपया शुरू होने से 15 मिनट पहले फिर कोशिश कीजिए।",
    "This session ended more than 12 hours ago. Please ask the Organizer or a co-organizer to mark you present.": "यह सत्र 12 घंटे से भी पहले खत्म हो चुका है। कृपया आयोजक या सह-आयोजक से उपस्थिति दर्ज करने को कहिए।",
    "This e-mail ID is not on the list for this session.": "यह ई-मेल आईडी इस सत्र की सूची में नहीं है।",
    "This e-mail ID is on the list more than once. Please say which one.": "यह ई-मेल आईडी सूची में एक से ज़्यादा बार है। कृपया बताइए कि कौन सी है।",
    "New lists are started by Organizers that Townhall Records has set up. Please ask us to add the e-mail ID, and you can begin right away.": "नई सूची वे आयोजक शुरू करते हैं जिन्हें टाउनहॉल रिकॉर्ड्स ने जोड़ा है। कृपया हमसे ई-मेल आईडी जुड़वा लीजिए, फिर आप तुरंत शुरू कर सकते हैं।",
    "Choose an Excel file, a CSV file or paste the list.": "कृपया एक्सेल फ़ाइल, CSV फ़ाइल चुनिए या सूची चिपकाइए।",
    "Please type a name for this list, 2 to 80 letters.": "कृपया इस सूची का नाम लिखिए, 2 से 80 अक्षर।",
    "There is nothing to bring in: every row had a problem.": "जोड़ने के लिए कुछ नहीं है: हर पंक्ति में कोई समस्या थी।",
    "A list can hold up to 6000 people.": "एक सूची में अधिकतम 6000 लोग हो सकते हैं।",
    "One person can organise up to 10 lists here.": "एक व्यक्ति यहाँ अधिकतम 10 सूचियाँ चला सकता है।",
    "Too many tries. Please wait a little and try again.": "बहुत बार कोशिश हो चुकी है। कृपया थोड़ी देर रुककर फिर कोशिश कीजिए।",
    "This role cannot do this. Please ask the Organizer.": "यह काम इस भूमिका से नहीं हो सकता। कृपया आयोजक से कहिए।",
    "This list has been closed. Nothing can be marked here.": "यह सूची बंद हो चुकी है। यहाँ किसी की उपस्थिति दर्ज नहीं हो सकती।",
    "Make a session, mark who is present, close it and download the sheet. For Organizers and co-organizers.": "सत्र बनाइए, उपस्थित लोगों को दर्ज कीजिए, उसे बंद कीजिए और शीट डाउनलोड कीजिए। आयोजक और सह-आयोजकों के लिए।",
    "Step 2. Sessions": "चरण 2. सत्र",
    "Step 3. Mark present, close and download": "चरण 3. उपस्थित दर्ज करें, बंद करें और डाउनलोड करें",
    "Step 2. Mark present": "चरण 2. उपस्थित दर्ज करें",
    "Sessions": "सत्र",
    "Mark": "दर्ज करें",
    "Opens after a list is chosen": "सूची चुनने के बाद खुलता है",
    "Opens after a session is chosen": "सत्र चुनने के बाद खुलता है",
    "Opens after sign in": "साइन इन के बाद खुलता है",
    "Choose the list that people will be marked from.": "वह सूची चुनिए जिससे लोगों को दर्ज किया जाएगा।",
    "Upload a sheet": "शीट अपलोड कीजिए",
    "Paste the rows": "पंक्तियाँ चिपकाइए",
    "CSV file": "CSV फ़ाइल",
    "Excel file": "Excel फ़ाइल",
    "Flat / House / Member ID, Name, E-mail ID": "फ़्लैट / मकान / सदस्य आईडी, नाम, ई-मेल आईडी",
    "Please choose a file.": "कृपया फ़ाइल चुनिए।",
    "The list is ready.": "सूची तैयार है।",
    "Check the sheet": "शीट जाँचिए",
    "Make the list": "सूची बनाइए",
    "Name of the list": "सूची का नाम",
    "Country": "देश",
    "How to bring in the rows": "पंक्तियाँ कैसे लानी हैं",
    "Rows": "पंक्तियाँ",
    "Or choose a file": "या फ़ाइल चुनिए",
    "Each row needs a Flat / House / Member ID, a Name and an e-mail ID. The e-mail ID is how a person signs in.": "हर पंक्ति में फ़्लैट / मकान / सदस्य आईडी, नाम और ई-मेल आईडी चाहिए। ई-मेल आईडी से ही व्यक्ति साइन इन करता है।",
    "Get the template:": "टेम्पलेट लीजिए:",
    "Excel": "Excel",
    "CSV": "CSV",
    "Voters sign in and mark present at this link:": "मतदाता इस लिंक पर साइन इन करके उपस्थित दर्ज करते हैं:",
    "Copy the link": "लिंक कॉपी करें",
    "Only the Organizer makes or closes a session. A co-organizer can mark people present.": "सत्र केवल आयोजक बनाता या बंद करता है। सह-आयोजक लोगों को उपस्थित दर्ज कर सकता है।",
    "There is no session yet.": "अभी कोई सत्र नहीं है।",
    "Title": "शीर्षक",
    "Date and time": "तारीख़ और समय",
    "Place": "स्थान",
    "How": "कैसे",
    "Present": "उपस्थित",
    "Closed": "बंद",
    "In person": "सामने उपस्थित",
    "Online": "ऑनलाइन",
    "Offline": "ऑफ़लाइन",
    "Open for marking": "दर्ज करने के लिए खुला",
    "Create the session": "सत्र बनाइए",
    "Session created.": "सत्र बन गया।",
    "New session": "नया सत्र",
    "How people are checked": "लोगों की जाँच कैसे होगी",
    "In an online session, voters mark themselves present after they sign in. In an in person or offline session, the Organizer or a co-organizer marks them.": "ऑनलाइन सत्र में मतदाता साइन इन करके खुद को उपस्थित दर्ज करते हैं। सामने या ऑफ़लाइन सत्र में आयोजक या सह-आयोजक उन्हें दर्ज करता है।",
    "Flat / House / Member ID or Name": "फ़्लैट / मकान / सदस्य आईडी या नाम",
    "Find a person": "व्यक्ति खोजिए",
    "Find": "खोजें",
    "Flat / House / Member ID": "फ़्लैट / मकान / सदस्य आईडी",
    "Not marked": "दर्ज नहीं",
    "Mark present": "उपस्थित दर्ज करें",
    "Only the first 50 matches are shown. Use the find box, or download the sheet.": "केवल पहले 50 नतीजे दिखते हैं। खोज बॉक्स इस्तेमाल कीजिए, या शीट डाउनलोड कीजिए।",
    "Mark only a person who is present in the room or on paper.": "केवल उसी व्यक्ति को दर्ज कीजिए जो कमरे में या कागज़ पर उपस्थित है।",
    "Download the sheet (CSV)": "शीट डाउनलोड करें (CSV)",
    "Close the session": "सत्र बंद कीजिए",
    "Marked present.": "उपस्थित दर्ज हुआ।",
    "Close this session?": "यह सत्र बंद करें?",
    "Nobody can be marked after it is closed.": "बंद होने के बाद किसी को दर्ज नहीं किया जा सकता।",
    "Yes, close it": "हाँ, बंद कीजिए",
    "Session closed.": "सत्र बंद हो गया।",
    "This e-mail ID is not on the list.": "यह ई-मेल आईडी सूची में नहीं है।",
    "There is no open session now.": "अभी कोई खुला सत्र नहीं है।",
    "This session is not online. Please ask the Organizer or a co-organizer to mark present.": "यह सत्र ऑनलाइन नहीं है। कृपया आयोजक या सह-आयोजक से उपस्थित दर्ज करने को कहिए।",
    "Already marked present.": "उपस्थित पहले ही दर्ज है।",
    "will be added.": "जोड़े जाएँगे।",
    "will be left out.": "छोड़ दिए जाएँगे।",
    "No e-mail ID, or the e-mail ID is not valid. The e-mail ID is how a person is verified.": "ई-मेल आईडी नहीं है, या मान्य नहीं है। ई-मेल आईडी से ही व्यक्ति की पहचान होती है।",
    "No Flat / House / Member ID.": "फ़्लैट / मकान / सदस्य आईडी नहीं है।",
    "The Flat / House / Member ID looks wrong (for example a phone number or an e-mail ID).": "फ़्लैट / मकान / सदस्य आईडी गलत लगती है (जैसे फ़ोन नंबर या ई-मेल आईडी)।",
    "No name, or the name is too long.": "नाम नहीं है, या नाम बहुत लंबा है।",
    "The same ID and e-mail ID appear earlier.": "यही आईडी और ई-मेल आईडी पहले आ चुकी हैं।",
    "This e-mail ID has already marked one person present in this session. An e-mail ID counts as one person, even on more than one flat. To mark someone else, please ask the Organizer or a co-organizer.": "इस ई-मेल आईडी से इस सत्र में एक व्यक्ति की उपस्थिति पहले ही दर्ज हो चुकी है। एक ई-मेल आईडी एक व्यक्ति गिनी जाती है, चाहे वह एक से ज़्यादा फ़्लैट में हो। किसी और की उपस्थिति दर्ज कराने के लिए कृपया आयोजक या सह-आयोजक से कहिए।",
    "This session was closed at the same moment.": "यह सत्र ठीक उसी समय बंद कर दिया गया।",
    "This session is already closed.": "यह सत्र पहले ही बंद हो चुका है।",
    "Several codes were sent to this e-mail ID already. Please check the inbox (and the spam folder), or try again in an hour.": "इस ई-मेल आईडी पर कई कोड पहले ही भेजे जा चुके हैं। कृपया इनबॉक्स (और स्पैम फ़ोल्डर) देखिए, या एक घंटे बाद फिर कोशिश कीजिए।",
    "This e-mail ID has had all its codes for today. Please try again tomorrow.": "इस ई-मेल आईडी के लिए आज के सभी कोड भेजे जा चुके हैं। कृपया कल फिर कोशिश कीजिए।",
    "Someone else changed this at the same moment. Please look again and try once more.": "उसी समय किसी और ने इसे बदल दिया। कृपया फिर से देखिए और एक बार और कोशिश कीजिए।",
    "We could not find the heading row. The first column should be called 'Flat / House / Member ID' (or 'ID'). Please use the template.": "हमें शीर्षक वाली पंक्ति नहीं मिली। पहले कॉलम का नाम 'Flat / House / Member ID' (या 'ID') होना चाहिए। कृपया टेम्पलेट इस्तेमाल कीजिए।",
    "The Excel file is empty.": "Excel फ़ाइल खाली है।",
    "There is nothing to read. Please choose a file or paste the list.": "पढ़ने के लिए कुछ नहीं है। कृपया फ़ाइल चुनिए या सूची चिपकाइए।",
    "The heading row was found but there are no people below it.": "शीर्षक वाली पंक्ति मिली, पर उसके नीचे कोई व्यक्ति नहीं है।",
    "More than 6000 rows. Please split the list.": "6000 से ज़्यादा पंक्तियाँ हैं। कृपया सूची को बाँट लीजिए।",
    "This does not look like an Excel (.xlsx) file.": "यह Excel (.xlsx) फ़ाइल नहीं लगती।",
    "This Excel file has too many parts.": "इस Excel फ़ाइल में बहुत ज़्यादा हिस्से हैं।",
    "The Excel file is damaged.": "Excel फ़ाइल ख़राब है।",
    "This Excel file expands to an unreasonable size.": "यह Excel फ़ाइल खुलने पर बहुत ज़्यादा बड़ी हो जाती है।",
    "This Excel file uses a compression this reader does not know.": "यह Excel फ़ाइल ऐसे ढंग से सिकोड़ी गई है जिसे यह प्रोग्राम पढ़ नहीं सकता।",
    "This Excel file is larger than 8 MB. Please split the list.": "यह Excel फ़ाइल 8 MB से बड़ी है। कृपया सूची को बाँट लीजिए।",
    "The first sheet of the Excel file could not be found.": "Excel फ़ाइल की पहली शीट नहीं मिली।",
    "This file is larger than 3 MB. Please split the list.": "यह फ़ाइल 3 MB से बड़ी है। कृपया सूची को बाँट लीजिए।",
    "A quotation mark was opened and never closed. Please check the file.": "एक उद्धरण-चिह्न खोला गया पर बंद नहीं हुआ। कृपया फ़ाइल जाँच लीजिए।",
    "India": "भारत",
    "Bangladesh": "बांग्लादेश",
    "Bhutan": "भूटान",
    "Nepal": "नेपाल",
    "Sri Lanka": "श्रीलंका",
    "Singapore": "सिंगापुर",
    "United Arab Emirates": "संयुक्त अरब अमीरात",
    "United Kingdom": "यूनाइटेड किंगडम",
    "United States": "संयुक्त राज्य अमेरिका",
    "Limited view: names and e-mail IDs are partly hidden, here and in the downloaded sheet. Only the Organizer sees them in full.": "सीमित दृश्य: यहाँ और डाउनलोड की गई शीट में नाम और ई-मेल आईडी आंशिक रूप से ढके हैं। उन्हें पूरा केवल आयोजक देखता है।",
    "Full view: names and e-mail IDs are shown in full, here and in the downloaded sheet.": "पूरा दृश्य: यहाँ और डाउनलोड की गई शीट में नाम और ई-मेल आईडी पूरे दिखते हैं।",
    "This e-mail ID is on more than one flat. It counts as one person, so it can mark one person present in each session. To mark someone else, please ask the Organizer or a co-organizer.": "यह ई-मेल आईडी एक से ज़्यादा फ़्लैट में है। यह एक व्यक्ति गिनी जाती है, इसलिए हर सत्र में एक व्यक्ति की उपस्थिति दर्ज कर सकती है। किसी और की उपस्थिति दर्ज कराने के लिए कृपया आयोजक या सह-आयोजक से कहिए।",
    "This page could not be opened just now. Nothing was changed. Please try again.": "यह पन्ना अभी खुल नहीं सका। कुछ भी नहीं बदला है। कृपया फिर कोशिश कीजिए।",
    "Try again": "फिर कोशिश कीजिए",
    // ---- written for Attendance (version 0.15.0). A native Hindi reader must read each one; the numbered list below is the same as docs/HINDI-NEW.md.
    // NEEDS NATIVE REVIEW (version 0.15.0)
    //   1. "This list has no final list yet, so a session cannot be made. Please send the Voter List file first."
    //   2. "Sign-in codes by e-mail are used up for today. Please try again tomorrow."
    //   3. "This request was not made by the Attendance page."
    //   4. "Something went wrong on our side. Nothing was lost; please try again in a moment."
    //   5. "This Excel file has more than 400,000 cells. Please split the list."
    //   6. "This Excel file has more than 100,000 rows. Please split the list."
    //   7. "This Excel file has more than 400,000 shared strings. Please split the list."
    //   8. "This Excel file has more than 65,000 cell styles. Please save it again without the extra formatting."
    //   9. "This Excel file has more than 1,000 number formats. Please save it again without the extra formatting."
    //   10. "Uploaded by the Organizer, not verified by a Voter List"
    //   11. "From a Voter List file, checked against its signature"
    //   12. "Voters do not sign in here. They use the link of the list."
    //   13. "Step 1. Choose or make the list"
    //   14. "There is no list yet. Bring in a Voter List file, or upload a sheet, below."
    //   15. "From a Voter List file"
    //   16. "Check and use this file"
    //   17. "This is not a voter list file (we could not read it as JSON), so nothing was imported."
    //   18. "The Organizer of a Voter List asks it for a file of the final list, and sends that file here. The file holds names and e-mail IDs, so please keep it private."
    //   19. "Voter List file"
    //   20. ". Everyone on it is taken from the sheet as typed."
    //   21. "Nobody can be added from this sheet yet."
    //   22. "The first people, with names and e-mail IDs partly hidden."
    //   23. ": use this only when there is no Voter List file."
    //   24. "will be on the list but marked as not allowed to attend."
    //   25. "or"
    //   26. "Attendance is a research tool, not legal advice."
    //   27. "This service has no Voter List key set up yet, so it cannot check a file. Nothing was imported."
    //   28. "This file was not signed by the Voter List this service trusts, so we have not used it."
    //   29. "This file has been changed since it was issued (its fingerprint does not match), so we have not used it. Please send it exactly as it was issued."
    //   30. "The signature on this file does not check out, so we have not used it. Please send it exactly as it was issued."
    //   31. "This file is not signed, so we have not used it."
    //   32. "This file is signed in a way we do not accept, so we have not used it."
    //   33. "We can read voter list files of version 1, 2 or 3 only."
    //   34. "This does not look like a voter list file we can use, so we have not used it. Please send the file exactly as it was issued."
    //   35. "This file says it was issued later than now, so we cannot use it. Please check the clock of the Voter List, or ask it for a new file."
    //   36. "This file is more than 7 days old, so we cannot use it to start a new list here. Please ask the Voter List for a new file and send that."
    //   37. "This list was erased. Nothing can be added to it."
    //   38. "This list already belongs to another Organizer here, so we cannot add a file for it from you. The Organizer of the list can send it."
    //   39. "We already hold this exact file for this list, so nothing was changed."
    //   40. "We already hold a file for the same final list, so nothing was changed."
    //   41. "This file is older than the one we already hold for this list, so we have not used it. Nothing was changed. If you want the older list, ask the Voter List for a new file."
    //   42. "We already hold a file for the same final list and the same date, so nothing was changed."
    //   43. "Please sign in first."
    //   44. "This file was issued to another person, so we cannot use it for you. Only the Organizer it was issued to can send it."
    //   45. "The list was made from this file."
    //   46. "The newer file was added. Earlier sessions keep the list they were made on."
    //   47. "Many people are saving at the same moment. Nothing was changed; please try again in a few seconds."
    //   48. "Please send the file with POST."
    //   49. "The voter list file is not in the shape we expect, so we have not used it. Please send the file exactly as it was issued."
    //   50. "We can read voter list files of version 1 or 2 only."
    //   51. "A version 2 file must name the meeting or election it was made for."
    //   52. "A version 1 file does not name a meeting; this one does, so it is not a file we can trust."
    //   53. "The date in the file (asOf) is missing or is not a real date."
    //   54. "The file does not say which list it belongs to."
    //   55. "The file has no valid fingerprint."
    //   56. "The file is not signed. We cannot use an unsigned voter list."
    //   57. "The file does not carry the fingerprint of the frozen list."
    //   58. "The file has no list of people."
    //   59. "A line in the list of people is not in the shape we expect."
    //   60. "A person in the file has an e-mail ID that does not look like an address."
    //   61. "The same e-mail ID is on the list twice, so the list is not one we can trust."
    //   62. "A person has no unit."
    //   63. "A person's canVote or canAttend is missing."
    //   64. "A person's weight is not a whole number of thousandths, 0 or more."
    //   65. "A person who may not vote carries a weight, which the list's own contract says cannot happen."
    //   66. "A proxy entry does not look like an e-mail ID."
    //   67. "A version 1 file cannot carry proxies."
    //   68. "A person's list of proxies is not a list of e-mail IDs."
    //   69. "A person's proxyFor is not the first of their proxies, so the file disagrees with itself."
    //   70. "A version 1 file should carry no proxies, but this one does."
    //   71. "A person has proxyFor but no list of proxies, so we cannot tell if they hold more than one."
    //   72. "The file has no counts."
    //   73. "Please send the file exactly as it was issued."
    //   74. "Only the Organizer of this list can do that."
    //   75. "You are the Organizer of this list already."
    //   76. "That person is the Organizer of this list."
    //   77. "That person is not a co-organizer of this list."
    //   78. "This place has asked for all the sign-in codes it may ask for today. Please try again tomorrow, or from another network."
    //   79. "If that e-mail ID can be reached, a six-digit code is on its way."
    //   80. "Too many files in the last hour. Please wait a little and try again."
    //   81. "The ID is too long (40 characters at most)."
    //   82. "The name is too long (120 characters at most)."
    //   83. "Allowed to attend could not be read (an error, a formula with no saved result, or a value over 200 characters)."
    //   84. "Allowed to attend should be Yes or No."
    //   85. "Allowed to vote should be Yes or No."
    //   86. "Row 3: The ID is too long (40 characters at most)."
    //   87. "Capacity \"Boss\" is not one of Owner / 1st Name in Registration, Co-owner, Tenant, Proxy, Member."
    //   88. "Authorized to vote says \"Maybe\". Please write Yes or leave it blank."
    //   89. "A list can have at most 10 co-organizers, and the Organizer cannot be one."
    //   90. "This file is genuine, but it is an older kind (version 2) that does not say who it was issued to, so we cannot tell that it is for you, and it has no name for the list. Please ask the Voter List for a version 3 file and send that."
    //   91. "This file is too large (the most we take is 4 MB). Nothing was imported."
    //   92. "The file has a field we do not know (\"x\"). We have not used it; please send the file as it was issued."
    //   93. "A person has a field we do not know (\"x\")."
    //   94. "The file's own count of \"people\" does not match the people in it, so it may have been changed."
    //   95. "People of one unit (\"A-1\") carry different weights, so we do not know which is right."
    //   96. "This voter list file has more than 5000 people, which is more than we take in one file. Nothing was imported."
    //   97. "Two columns are headed like 'Allowed to attend' ('Allowed to attend', 'Attend ok'), and it is not clear which one counts. Please keep one of them. Rows 5, 6 are the same person with different answers in 'Allowed to attend' (Yes on one row, No on another). Please keep one row for each person, or make the rows agree. The 'Allowed to attend' column must hold Yes or No, or be left empty. Rows 3, 4 hold something else (a value that is not Yes or No, an error, a formula with no saved result, or a value over 200 characters). Please correct them. Nothing was uploaded."
    // END NEEDS NATIVE REVIEW
    "This list has no final list yet, so a session cannot be made. Please send the Voter List file first.": "इस सूची में अभी अंतिम सूची नहीं है, इसलिए सत्र नहीं बनाया जा सकता। कृपया पहले वोटर लिस्ट की फ़ाइल भेजिए।",
    "Sign-in codes by e-mail are used up for today. Please try again tomorrow.": "आज के लिए ई-मेल से साइन-इन कोड भेजने की सीमा पूरी हो चुकी है। कृपया कल फिर कोशिश कीजिए।",
    "This request was not made by the Attendance page.": "यह अनुरोध उपस्थिति के पन्ने से नहीं किया गया।",
    "Something went wrong on our side. Nothing was lost; please try again in a moment.": "हमारी तरफ़ से कुछ गड़बड़ हो गई। कुछ भी खोया नहीं है; कृपया थोड़ी देर बाद फिर कोशिश कीजिए।",
    "This Excel file has more than 400,000 cells. Please split the list.": "इस Excel फ़ाइल में 400,000 से ज़्यादा सेल हैं। कृपया सूची को बाँट लीजिए।",
    "This Excel file has more than 100,000 rows. Please split the list.": "इस Excel फ़ाइल में 100,000 से ज़्यादा पंक्तियाँ हैं। कृपया सूची को बाँट लीजिए।",
    "This Excel file has more than 400,000 shared strings. Please split the list.": "इस Excel फ़ाइल में 400,000 से ज़्यादा साझा टेक्स्ट हैं। कृपया सूची को बाँट लीजिए।",
    "This Excel file has more than 65,000 cell styles. Please save it again without the extra formatting.": "इस Excel फ़ाइल में 65,000 से ज़्यादा सेल शैलियाँ हैं। कृपया इसे फ़ालतू फ़ॉर्मेटिंग हटाकर दोबारा सहेजिए।",
    "This Excel file has more than 1,000 number formats. Please save it again without the extra formatting.": "इस Excel फ़ाइल में 1,000 से ज़्यादा संख्या प्रारूप हैं। कृपया इसे फ़ालतू फ़ॉर्मेटिंग हटाकर दोबारा सहेजिए।",
    "This place has asked for all the sign-in codes it may ask for today. Please try again tomorrow, or from another network.": "इस जगह से आज के लिए माँगे जा सकने वाले सभी साइन-इन कोड माँगे जा चुके हैं। कृपया कल फिर कोशिश कीजिए, या किसी दूसरे नेटवर्क से कीजिए।",
    "If that e-mail ID can be reached, a six-digit code is on its way.": "यदि उस ई-मेल आईडी तक पहुँचा जा सका, तो छह अंकों का कोड भेजा जा रहा है।",
    "Too many files in the last hour. Please wait a little and try again.": "पिछले एक घंटे में बहुत ज़्यादा फ़ाइलें आ गईं। कृपया थोड़ा रुककर फिर कोशिश कीजिए।",
    "Only the Organizer of this list can do that.": "यह काम केवल इस सूची का आयोजक कर सकता है।",
    "You are the Organizer of this list already.": "आप पहले से ही इस सूची के आयोजक हैं।",
    "That person is the Organizer of this list.": "वह व्यक्ति इस सूची का आयोजक है।",
    "That person is not a co-organizer of this list.": "वह व्यक्ति इस सूची का सह-आयोजक नहीं है।",
    "This service has no Voter List key set up yet, so it cannot check a file. Nothing was imported.": "इस सेवा में अभी वोटर लिस्ट की कुंजी तैयार नहीं है, इसलिए यह फ़ाइल जाँच नहीं सकती। कुछ भी लाया नहीं गया।",
    "This file was not signed by the Voter List this service trusts, so we have not used it.": "यह फ़ाइल उस वोटर लिस्ट ने हस्ताक्षरित नहीं की जिस पर यह सेवा भरोसा करती है, इसलिए हमने इसे उपयोग नहीं किया।",
    "This file has been changed since it was issued (its fingerprint does not match), so we have not used it. Please send it exactly as it was issued.": "जारी होने के बाद यह फ़ाइल बदल गई है (इसका फ़िंगरप्रिंट मेल नहीं खाता), इसलिए हमने इसे उपयोग नहीं किया। कृपया इसे ठीक वैसे ही भेजिए जैसी जारी हुई थी।",
    "The signature on this file does not check out, so we have not used it. Please send it exactly as it was issued.": "इस फ़ाइल का हस्ताक्षर जाँच में सही नहीं निकला, इसलिए हमने इसे उपयोग नहीं किया। कृपया इसे ठीक वैसे ही भेजिए जैसी जारी हुई थी।",
    "This file is not signed, so we have not used it.": "यह फ़ाइल हस्ताक्षरित नहीं है, इसलिए हमने इसे उपयोग नहीं किया।",
    "This file is signed in a way we do not accept, so we have not used it.": "यह फ़ाइल ऐसे ढंग से हस्ताक्षरित है जिसे हम उपयोग नहीं कर सकते, इसलिए हमने इसे उपयोग नहीं किया।",
    "We can read voter list files of version 1, 2 or 3 only.": "हम केवल संस्करण 1, 2 या 3 की मतदाता सूची की फ़ाइलें पढ़ सकते हैं।",
    "This does not look like a voter list file we can use, so we have not used it. Please send the file exactly as it was issued.": "यह ऐसी मतदाता सूची की फ़ाइल नहीं लगती जिसे हम उपयोग कर सकें, इसलिए हमने इसे उपयोग नहीं किया। कृपया फ़ाइल ठीक वैसी ही भेजिए जैसी जारी हुई थी।",
    "This file says it was issued later than now, so we cannot use it. Please check the clock of the Voter List, or ask it for a new file.": "इस फ़ाइल में लिखा है कि यह अभी के समय से बाद की तारीख़ में जारी हुई है, इसलिए हम इसे उपयोग नहीं कर सकते। कृपया वोटर लिस्ट की घड़ी जाँचिए, या उससे नई फ़ाइल माँगिए।",
    "This file is more than 7 days old, so we cannot use it to start a new list here. Please ask the Voter List for a new file and send that.": "यह फ़ाइल 7 दिन से ज़्यादा पुरानी है, इसलिए हम इससे यहाँ नई सूची शुरू नहीं कर सकते। कृपया वोटर लिस्ट से नई फ़ाइल माँगकर वही भेजिए।",
    "This list was erased. Nothing can be added to it.": "यह सूची मिटा दी गई है। इसमें कुछ भी जोड़ा नहीं जा सकता।",
    "This list already belongs to another Organizer here, so we cannot add a file for it from you. The Organizer of the list can send it.": "यह सूची यहाँ पहले से किसी दूसरे आयोजक की है, इसलिए हम आपसे इसके लिए फ़ाइल नहीं जोड़ सकते। इस सूची का आयोजक इसे भेज सकता है।",
    "We already hold this exact file for this list, so nothing was changed.": "यही फ़ाइल इस सूची के लिए हमारे पास पहले से है, इसलिए कुछ नहीं बदला।",
    "We already hold a file for the same final list, so nothing was changed.": "इसी अंतिम सूची की एक फ़ाइल हमारे पास पहले से है, इसलिए कुछ नहीं बदला।",
    "This file is older than the one we already hold for this list, so we have not used it. Nothing was changed. If you want the older list, ask the Voter List for a new file.": "यह फ़ाइल उस फ़ाइल से पुरानी है जो इस सूची के लिए हमारे पास पहले से है, इसलिए हमने इसे उपयोग नहीं किया। कुछ नहीं बदला। यदि आपको पुरानी सूची चाहिए, तो वोटर लिस्ट से नई फ़ाइल माँगिए।",
    "We already hold a file for the same final list and the same date, so nothing was changed.": "इसी अंतिम सूची और इसी तारीख़ की एक फ़ाइल हमारे पास पहले से है, इसलिए कुछ नहीं बदला।",
    "Please sign in first.": "कृपया पहले साइन इन कीजिए।",
    "This file was issued to another person, so we cannot use it for you. Only the Organizer it was issued to can send it.": "यह फ़ाइल किसी और व्यक्ति को जारी हुई थी, इसलिए आप इसे यहाँ नहीं भेज सकते। इसे केवल वही आयोजक भेज सकता है जिसे यह जारी हुई थी।",
    "The list was made from this file.": "सूची इस फ़ाइल से बनाई गई।",
    "The newer file was added. Earlier sessions keep the list they were made on.": "नई फ़ाइल जोड़ दी गई। पहले के सत्र उसी सूची पर रहते हैं जिस पर वे बने थे।",
    "Many people are saving at the same moment. Nothing was changed; please try again in a few seconds.": "बहुत से लोग एक ही समय सहेज रहे हैं। कुछ नहीं बदला; कृपया कुछ सेकंड बाद फिर कोशिश कीजिए।",
    "Please send the file with POST.": "कृपया फ़ाइल POST से भेजिए।",
    "This is not a voter list file (we could not read it as JSON), so nothing was imported.": "यह मतदाता सूची की फ़ाइल नहीं है (हम इसे JSON के रूप में पढ़ नहीं सके), इसलिए कुछ भी लाया नहीं गया।",
    "The voter list file is not in the shape we expect, so we have not used it. Please send the file exactly as it was issued.": "मतदाता सूची की फ़ाइल उस रूप में नहीं है जिसकी हमें उम्मीद है, इसलिए हमने इसे उपयोग नहीं किया। कृपया फ़ाइल ठीक वैसी ही भेजिए जैसी जारी हुई थी।",
    "We can read voter list files of version 1 or 2 only.": "हम केवल संस्करण 1 या 2 की मतदाता सूची की फ़ाइलें पढ़ सकते हैं।",
    "A version 2 file must name the meeting or election it was made for.": "संस्करण 2 की फ़ाइल में उस बैठक या चुनाव का नाम होना चाहिए जिसके लिए वह बनी है।",
    "A version 1 file does not name a meeting; this one does, so it is not a file we can trust.": "संस्करण 1 की फ़ाइल में किसी बैठक का नाम नहीं होता; इसमें है, इसलिए यह ऐसी फ़ाइल नहीं जिस पर हम भरोसा कर सकें।",
    "The date in the file (asOf) is missing or is not a real date.": "फ़ाइल में तारीख़ (asOf) नहीं है, या वह असली तारीख़ नहीं है।",
    "The file does not say which list it belongs to.": "फ़ाइल में यह नहीं लिखा कि वह किस सूची की है।",
    "The file has no valid fingerprint.": "फ़ाइल में सही फ़िंगरप्रिंट नहीं है।",
    "The file is not signed. We cannot use an unsigned voter list.": "फ़ाइल हस्ताक्षरित नहीं है। हम बिना हस्ताक्षर की मतदाता सूची उपयोग नहीं कर सकते।",
    "The file does not carry the fingerprint of the frozen list.": "फ़ाइल में बंद की गई सूची का फ़िंगरप्रिंट नहीं है।",
    "The file has no list of people.": "फ़ाइल में लोगों की सूची नहीं है।",
    "A line in the list of people is not in the shape we expect.": "लोगों की सूची की एक पंक्ति उस रूप में नहीं है जिसकी हमें उम्मीद है।",
    "A person in the file has an e-mail ID that does not look like an address.": "फ़ाइल में किसी व्यक्ति की ई-मेल आईडी पते जैसी नहीं दिखती।",
    "The same e-mail ID is on the list twice, so the list is not one we can trust.": "एक ही ई-मेल आईडी सूची में दो बार है, इसलिए यह ऐसी सूची नहीं जिस पर हम भरोसा कर सकें।",
    "A person has no unit.": "किसी व्यक्ति के साथ फ़्लैट / इकाई नहीं लिखी है।",
    "A person's canVote or canAttend is missing.": "किसी व्यक्ति के canVote या canAttend की जानकारी नहीं है।",
    "A person's weight is not a whole number of thousandths, 0 or more.": "किसी व्यक्ति का भार (weight) हज़ारवें हिस्सों की पूरी संख्या नहीं है, जो 0 या उससे ज़्यादा होनी चाहिए।",
    "A person who may not vote carries a weight, which the list's own contract says cannot happen.": "जिस व्यक्ति को वोट देने का हक़ नहीं है, उसके साथ भार लिखा है, जबकि सूची का क़रार कहता है कि ऐसा नहीं हो सकता।",
    "A proxy entry does not look like an e-mail ID.": "प्रतिनिधि (प्रॉक्सी) की एक प्रविष्टि ई-मेल आईडी जैसी नहीं दिखती।",
    "A version 1 file cannot carry proxies.": "संस्करण 1 की फ़ाइल में प्रतिनिधि (प्रॉक्सी) नहीं हो सकते।",
    "A person's list of proxies is not a list of e-mail IDs.": "किसी व्यक्ति के प्रतिनिधियों (प्रॉक्सी) की सूची ई-मेल आईडी की सूची नहीं है।",
    "A person's proxyFor is not the first of their proxies, so the file disagrees with itself.": "किसी व्यक्ति का proxyFor उसके प्रतिनिधियों में पहला नहीं है, इसलिए फ़ाइल में ही आपस में मेल नहीं है।",
    "A version 1 file should carry no proxies, but this one does.": "संस्करण 1 की फ़ाइल में प्रतिनिधि (प्रॉक्सी) नहीं होने चाहिए, पर इसमें हैं।",
    "A person has proxyFor but no list of proxies, so we cannot tell if they hold more than one.": "किसी व्यक्ति में proxyFor है पर प्रतिनिधियों की सूची नहीं है, इसलिए हम नहीं जान सकते कि वह एक से ज़्यादा रखता है या नहीं।",
    "The file has no counts.": "फ़ाइल में गिनतियाँ नहीं हैं।",
    "Please send the file exactly as it was issued.": "कृपया फ़ाइल ठीक वैसी ही भेजिए जैसी जारी हुई थी।",
    "The ID is too long (40 characters at most).": "आईडी बहुत लंबी है (अधिकतम 40 अक्षर)।",
    "The name is too long (120 characters at most).": "नाम बहुत लंबा है (अधिकतम 120 अक्षर)।",
    "Allowed to attend could not be read (an error, a formula with no saved result, or a value over 200 characters).": "'Allowed to attend' पढ़ा नहीं जा सका (कोई त्रुटि, बिना सहेजे नतीजे वाला फ़ॉर्मूला, या 200 अक्षरों से लंबा मान)।",
    "Allowed to attend should be Yes or No.": "'Allowed to attend' में Yes या No होना चाहिए।",
    "Allowed to vote should be Yes or No.": "'Allowed to vote' में Yes या No होना चाहिए।",
    "Uploaded by the Organizer, not verified by a Voter List": "आयोजक ने अपलोड की, वोटर लिस्ट से जाँची हुई नहीं",
    "From a Voter List file, checked against its signature": "वोटर लिस्ट की फ़ाइल से, उसके हस्ताक्षर से जाँची हुई",
    "Voters do not sign in here. They use the link of the list.": "मतदाता यहाँ साइन इन नहीं करते। वे सूची के लिंक का उपयोग करते हैं।",
    "Step 1. Choose or make the list": "चरण 1. सूची चुनिए या बनाइए",
    "There is no list yet. Bring in a Voter List file, or upload a sheet, below.": "अभी कोई सूची नहीं है। नीचे वोटर लिस्ट की फ़ाइल लाइए, या शीट अपलोड कीजिए।",
    "From a Voter List file": "वोटर लिस्ट की फ़ाइल से",
    "Check and use this file": "इस फ़ाइल को जाँचिए और उपयोग कीजिए",
    "The Organizer of a Voter List asks it for a file of the final list, and sends that file here. The file holds names and e-mail IDs, so please keep it private.": "वोटर लिस्ट का आयोजक उससे अंतिम सूची की फ़ाइल माँगता है और वही फ़ाइल यहाँ भेजता है। फ़ाइल में नाम और ई-मेल आईडी होते हैं, इसलिए कृपया इसे गोपनीय रखिए।",
    "Voter List file": "वोटर लिस्ट की फ़ाइल",
    ". Everyone on it is taken from the sheet as typed.": "। इसमें सब लोग शीट में जैसे लिखे हैं वैसे ही लिए जाते हैं।",
    "Nobody can be added from this sheet yet.": "इस शीट से अभी किसी को जोड़ा नहीं जा सकता।",
    "The first people, with names and e-mail IDs partly hidden.": "पहले कुछ लोग, नाम और ई-मेल आईडी आंशिक रूप से ढके हुए।",
    ": use this only when there is no Voter List file.": ": इसे तभी उपयोग कीजिए जब वोटर लिस्ट की फ़ाइल न हो।",
    "will be on the list but marked as not allowed to attend.": "सूची में रहेंगे, पर उपस्थित नहीं हो सकने वालों के रूप में चिह्नित होंगे।",
    "or": "या",
    "Attendance is a research tool, not legal advice.": "उपस्थिति एक शोध का साधन है, कानूनी सलाह नहीं।",
    // ---- written for the stepwise screen and the self-mark window (version 0.18.0, AT-4). A native Hindi reader must read each one; the numbered list below is the same as in docs/HINDI-NEW.md (section 0.18.0).
    // NEEDS NATIVE REVIEW (version 0.18.0)
    //   1. "You are signed out."
    //   2. "Step 3. Show the list and mark attendance"
    //   3. "Count"
    //   4. "Step 4. See the count live"
    //   5. "Close"
    //   6. "Step 5. Close the attendance and download"
    //   7. "Chosen:"
    //   8. "No list is chosen yet."
    //   9. "Set for this session."
    //   10. "Set for the list."
    //   11. "The built-in values are used."
    //   12. "Whole minutes only. Left empty, the built-in values are used."
    //   13. "Whole minutes only. Left empty, the setting of the list is used, and if it has none, the built-in values."
    //   14. "Minutes before the start"
    //   15. "Minutes after the start"
    //   16. "Self-mark window for the whole list"
    //   17. "Save for the list"
    //   18. "The window is saved."
    //   19. "Self-mark window (optional)"
    //   20. "By the team"
    //   21. "By e-mail code"
    //   22. "No, go back"
    //   23. "This list may be out of date. Please press Refresh."
    //   24. "Refresh"
    //   25. "Showing"
    //   26. "to"
    //   27. "of"
    //   28. "Nobody matches."
    //   29. "Flat / House / Member ID, Name or E-mail ID"
    //   30. "Mark this person present?"
    //   31. "Please check the person. A mark is kept in the signed log and cannot be taken back."
    //   32. "Yes, mark present"
    //   33. "How marked"
    //   34. "Previous page"
    //   35. "Next page"
    //   36. "Self-mark window for this session"
    //   37. "Save for this session"
    //   38. "This is a count of marks only. It does not say whether any meeting rule is met."
    //   39. "The count refreshes by itself every 20 seconds while this page is open and in view."
    //   40. "This session is closed, so the count no longer changes."
    //   41. "Marked present. The list could not be refreshed just now; please press Refresh."
    //   42. "Session closed. The list could not be refreshed just now; please press Refresh."
    //   43. "Please type whole minutes: from 0 to 1440 before the start, and from 15 to 2880 after it."
    //   44. "This session has not started yet. Please try again when it starts."
    //   45. "This session has not started yet. Please try again 30 minutes before it starts."
    //   46. "This session started more than 30 minutes ago. Please ask the Organizer or a co-organizer to mark you present."
    // END NEEDS NATIVE REVIEW
    "You are signed out.": "आप साइन आउट हो गए हैं।",
    "Step 3. Show the list and mark attendance": "चरण 3. सूची दिखाइए और उपस्थिति दर्ज कीजिए",
    "Count": "गिनती",
    "Step 4. See the count live": "चरण 4. गिनती सीधे देखिए",
    "Close": "बंद करें",
    "Step 5. Close the attendance and download": "चरण 5. उपस्थिति बंद कीजिए और डाउनलोड कीजिए",
    "Chosen:": "चुनी गई सूची:",
    "No list is chosen yet.": "अभी कोई सूची नहीं चुनी गई है।",
    "Set for this session.": "यह इसी सत्र के लिए तय की गई है।",
    "Set for the list.": "यह पूरी सूची के लिए तय की गई है।",
    "The built-in values are used.": "पहले से तय मान इस्तेमाल हो रहे हैं।",
    "Whole minutes only. Left empty, the built-in values are used.": "केवल पूरे मिनट लिखिए। खाली छोड़ने पर पहले से तय मान इस्तेमाल होंगे।",
    "Whole minutes only. Left empty, the setting of the list is used, and if it has none, the built-in values.": "केवल पूरे मिनट लिखिए। खाली छोड़ने पर सूची की सेटिंग इस्तेमाल होगी, और उसमें कुछ तय न हो तो पहले से तय मान।",
    "Minutes before the start": "शुरू होने से पहले के मिनट",
    "Minutes after the start": "शुरू होने के बाद के मिनट",
    "Self-mark window for the whole list": "पूरी सूची के लिए खुद उपस्थिति दर्ज करने की समय-सीमा",
    "Save for the list": "सूची के लिए सहेजिए",
    "The window is saved.": "समय-सीमा सहेज ली गई है।",
    "Self-mark window (optional)": "खुद उपस्थिति दर्ज करने की समय-सीमा (ज़रूरी नहीं)",
    "By the team": "टीम द्वारा",
    "By e-mail code": "ई-मेल कोड से",
    "No, go back": "नहीं, वापस जाइए",
    "This list may be out of date. Please press Refresh.": "यह सूची पुरानी हो सकती है। कृपया 'ताज़ा करें' दबाइए।",
    "Refresh": "ताज़ा करें",
    "Showing": "दिखा रहे हैं",
    "to": "से",
    "of": "में से",
    "Nobody matches.": "कोई नहीं मिला।",
    "Flat / House / Member ID, Name or E-mail ID": "फ़्लैट / मकान / सदस्य आईडी, नाम या ई-मेल आईडी",
    "Mark this person present?": "इस व्यक्ति की उपस्थिति दर्ज करें?",
    "Please check the person. A mark is kept in the signed log and cannot be taken back.": "कृपया व्यक्ति को जाँच लीजिए। उपस्थिति हस्ताक्षरित लॉग में रखी जाती है और वापस नहीं ली जा सकती।",
    "Yes, mark present": "हाँ, उपस्थित दर्ज करें",
    "How marked": "कैसे दर्ज हुई",
    "Previous page": "पिछला पन्ना",
    "Next page": "अगला पन्ना",
    "Self-mark window for this session": "इस सत्र के लिए खुद उपस्थिति दर्ज करने की समय-सीमा",
    "Save for this session": "इस सत्र के लिए सहेजिए",
    "This is a count of marks only. It does not say whether any meeting rule is met.": "यह केवल दर्ज उपस्थितियों की गिनती है। इससे यह तय नहीं होता कि बैठक का कोई मापदंड पूरा हुआ या नहीं।",
    "The count refreshes by itself every 20 seconds while this page is open and in view.": "यह पन्ना खुला और सामने दिखता रहने तक गिनती हर 20 सेकंड में स्वतः ताज़ा होती है।",
    "This session is closed, so the count no longer changes.": "यह सत्र बंद है, इसलिए गिनती अब नहीं बदलेगी।",
    "Marked present. The list could not be refreshed just now; please press Refresh.": "उपस्थिति दर्ज हो गई। सूची अभी ताज़ा नहीं हो सकी; कृपया 'ताज़ा करें' दबाइए।",
    "Session closed. The list could not be refreshed just now; please press Refresh.": "सत्र बंद हो गया। सूची अभी ताज़ा नहीं हो सकी; कृपया 'ताज़ा करें' दबाइए।",
    "Please type whole minutes: from 0 to 1440 before the start, and from 15 to 2880 after it.": "कृपया पूरे मिनट लिखिए: शुरू होने से पहले 0 से 1440 तक, और बाद में 15 से 2880 तक।",
    "This session has not started yet. Please try again when it starts.": "यह सत्र अभी शुरू नहीं हुआ है। कृपया शुरू होने पर फिर कोशिश कीजिए।",
  },
  patterns: [
    // ---- carried over from the Voter List file, word for word (the first one that matches wins, so the order is the source's)
    [/^Please choose a country from the list: (.+)\.$/, (c) => "कृपया सूची में से देश चुनिए: " + c.split(", ").map((x) => window.VL.tr(x)).join(", ") + "।"],
    [/^Mark present: ?(.*)$/, (u) => "उपस्थित दर्ज करें: " + u],
    [/^Test mode: the code is (.+)$/, (c) => "टेस्ट मोड: कोड है " + c],
    [/^(Change|Open): (.+)$/, (a, rest) => (a === "Change" ? "बदलें: " : "खोलें: ") + window.VL.tr(rest)],
    [/^(\d+) (person|people)$/, (n) => n + " व्यक्ति"],
    [/^(\d+) of (\d+) present\.$/, (a, b) => b + " में से " + a + " उपस्थित।"],
    [/^(\d+) sessions?$/, (n) => n + " सत्र"],
    [/^(\d+) rows?$/, (n) => n + " पंक्तियाँ"],
    [/^(\d+) of (\d+)$/, (a, b) => b + " में से " + a],
    [/^Please do not write phone numbers or e-mail IDs in the (title|place|name)\.$/, (w) => "कृपया " + ({ title: "शीर्षक", place: "स्थान", name: "नाम" })[w] + " में फ़ोन नंबर या ई-मेल आईडी न लिखिए।"],
    // ---- written for Attendance (version 0.15.0): the same list as above
    [/^Row (\d+): (.+)$/, (n, m) => "\u092A\u0902\u0915\u094D\u0924\u093F " + n + ": " + window.VL.tr(m)],
    [/^Capacity "(.*)" is not one of Owner \/ 1st Name in Registration, Co-owner, Tenant, Proxy, Member\.$/, (c) => "\u092D\u0942\u092E\u093F\u0915\u093E \"" + c + "\" \u0907\u0928\u092E\u0947\u0902 \u0938\u0947 \u0915\u094B\u0908 \u0928\u0939\u0940\u0902 \u0939\u0948: \u092E\u093E\u0932\u093F\u0915 / \u092A\u0902\u091C\u0940\u0915\u0930\u0923 \u092E\u0947\u0902 \u092A\u0939\u0932\u093E \u0928\u093E\u092E, \u0938\u0939-\u092E\u093E\u0932\u093F\u0915, \u0915\u093F\u0930\u093E\u092F\u0947\u0926\u093E\u0930, \u092A\u094D\u0930\u0924\u093F\u0928\u093F\u0927\u093F (\u092A\u094D\u0930\u0949\u0915\u094D\u0938\u0940), \u0938\u0926\u0938\u094D\u092F\u0964"],
    [/^Authorized to vote says "(.*)"\. Please write Yes or leave it blank\.$/, (v) => "'Authorized to vote' \u092E\u0947\u0902 \"" + v + "\" \u0932\u093F\u0916\u093E \u0939\u0948\u0964 \u0915\u0943\u092A\u092F\u093E Yes \u0932\u093F\u0916\u093F\u090F \u092F\u093E \u0916\u093E\u0932\u0940 \u091B\u094B\u0921\u093C\u093F\u090F\u0964"],
    [/^A list can have at most (\d+) co-organizers, and the Organizer cannot be one\.$/, (n) => "\u090F\u0915 \u0938\u0942\u091A\u0940 \u092E\u0947\u0902 \u0905\u0927\u093F\u0915\u0924\u092E " + n + " \u0938\u0939-\u0906\u092F\u094B\u091C\u0915 \u0939\u094B \u0938\u0915\u0924\u0947 \u0939\u0948\u0902, \u0914\u0930 \u0906\u092F\u094B\u091C\u0915 \u0938\u0939-\u0906\u092F\u094B\u091C\u0915 \u0928\u0939\u0940\u0902 \u0939\u094B \u0938\u0915\u0924\u093E\u0964"],
    [/^This file is genuine, but it is an older kind \(version (\d+)\) that does not say who it was issued to, so we cannot tell that it is for you, and it has no name for the list\. Please ask the Voter List for a version 3 file and send that\.$/, (v) => "\u092F\u0939 \u092B\u093C\u093E\u0907\u0932 \u0905\u0938\u0932\u0940 \u0939\u0948, \u092A\u0930 \u092F\u0939 \u092A\u0941\u0930\u093E\u0928\u0947 \u092A\u094D\u0930\u0915\u093E\u0930 (\u0938\u0902\u0938\u094D\u0915\u0930\u0923 " + v + ") \u0915\u0940 \u0939\u0948, \u091C\u093F\u0938\u092E\u0947\u0902 \u092F\u0939 \u0928\u0939\u0940\u0902 \u0932\u093F\u0916\u093E \u0915\u093F \u092F\u0939 \u0915\u093F\u0938\u0947 \u091C\u093E\u0930\u0940 \u0939\u0941\u0908, \u0907\u0938\u0932\u093F\u090F \u0939\u092E \u0928\u0939\u0940\u0902 \u091C\u093E\u0928 \u0938\u0915\u0924\u0947 \u0915\u093F \u092F\u0939 \u0906\u092A\u0915\u094B \u091C\u093E\u0930\u0940 \u0939\u0941\u0908 \u0939\u0948, \u0914\u0930 \u0907\u0938\u092E\u0947\u0902 \u0938\u0942\u091A\u0940 \u0915\u093E \u0928\u093E\u092E \u092D\u0940 \u0928\u0939\u0940\u0902 \u0939\u0948\u0964 \u0915\u0943\u092A\u092F\u093E \u0935\u094B\u091F\u0930 \u0932\u093F\u0938\u094D\u091F \u0938\u0947 \u0938\u0902\u0938\u094D\u0915\u0930\u0923 3 \u0915\u0940 \u092B\u093C\u093E\u0907\u0932 \u092E\u093E\u0901\u0917\u0915\u0930 \u0935\u0939\u0940 \u092D\u0947\u091C\u093F\u090F\u0964"],
    [/^This file is too large \(the most we take is (\d+) MB\)\. Nothing was imported\.$/, (n) => "\u092F\u0939 \u092B\u093C\u093E\u0907\u0932 \u092C\u0939\u0941\u0924 \u092C\u0921\u093C\u0940 \u0939\u0948 (\u0939\u092E \u0905\u0927\u093F\u0915\u0924\u092E " + n + " MB \u0924\u0915 \u0932\u0947\u0924\u0947 \u0939\u0948\u0902)\u0964 \u0915\u0941\u091B \u092D\u0940 \u0932\u093E\u092F\u093E \u0928\u0939\u0940\u0902 \u0917\u092F\u093E\u0964"],
    [/^The file has a field we do not know \("(.*)"\)\. We have not used it; please send the file as it was issued\.$/, (k) => "\u092B\u093C\u093E\u0907\u0932 \u092E\u0947\u0902 \u090F\u0915 \u0910\u0938\u093E \u0915\u094D\u0937\u0947\u0924\u094D\u0930 \u0939\u0948 \u091C\u093F\u0938\u0947 \u0939\u092E \u0928\u0939\u0940\u0902 \u091C\u093E\u0928\u0924\u0947 (\"" + k + "\")\u0964 \u0939\u092E\u0928\u0947 \u0907\u0938\u0947 \u0909\u092A\u092F\u094B\u0917 \u0928\u0939\u0940\u0902 \u0915\u093F\u092F\u093E; \u0915\u0943\u092A\u092F\u093E \u092B\u093C\u093E\u0907\u0932 \u0935\u0948\u0938\u0940 \u0939\u0940 \u092D\u0947\u091C\u093F\u090F \u091C\u0948\u0938\u0940 \u091C\u093E\u0930\u0940 \u0939\u0941\u0908 \u0925\u0940\u0964"],
    [/^A person has a field we do not know \("(.*)"\)\.$/, (k) => "\u0915\u093F\u0938\u0940 \u0935\u094D\u092F\u0915\u094D\u0924\u093F \u092E\u0947\u0902 \u090F\u0915 \u0910\u0938\u093E \u0915\u094D\u0937\u0947\u0924\u094D\u0930 \u0939\u0948 \u091C\u093F\u0938\u0947 \u0939\u092E \u0928\u0939\u0940\u0902 \u091C\u093E\u0928\u0924\u0947 (\"" + k + "\")\u0964"],
    [/^The file's own count of "(.*)" does not match the people in it, so it may have been changed\.$/, (k) => "\u092B\u093C\u093E\u0907\u0932 \u092E\u0947\u0902 \"" + k + "\" \u0915\u0940 \u0917\u093F\u0928\u0924\u0940 \u0909\u0938\u092E\u0947\u0902 \u0926\u093F\u090F \u0932\u094B\u0917\u094B\u0902 \u0938\u0947 \u092E\u0947\u0932 \u0928\u0939\u0940\u0902 \u0916\u093E\u0924\u0940, \u0907\u0938\u0932\u093F\u090F \u0939\u094B \u0938\u0915\u0924\u093E \u0939\u0948 \u0915\u093F \u0935\u0939 \u092C\u0926\u0932\u0940 \u0917\u0908 \u0939\u094B\u0964"],
    [/^People of one unit \("(.*)"\) carry different weights, so we do not know which is right\.$/, (u) => "\u090F\u0915 \u0939\u0940 \u092B\u093C\u094D\u0932\u0948\u091F / \u0907\u0915\u093E\u0908 (\"" + u + "\") \u0915\u0947 \u0932\u094B\u0917\u094B\u0902 \u0915\u0947 \u092D\u093E\u0930 \u0905\u0932\u0917-\u0905\u0932\u0917 \u0939\u0948\u0902, \u0907\u0938\u0932\u093F\u090F \u0939\u092E \u0928\u0939\u0940\u0902 \u091C\u093E\u0928 \u0938\u0915\u0924\u0947 \u0915\u093F \u0915\u094C\u0928-\u0938\u093E \u0938\u0939\u0940 \u0939\u0948\u0964"],
    [/^This voter list file has more than (\d+) people, which is more than we take in one file\. Nothing was imported\.$/, (n) => "\u0907\u0938 \u092E\u0924\u0926\u093E\u0924\u093E \u0938\u0942\u091A\u0940 \u0915\u0940 \u092B\u093C\u093E\u0907\u0932 \u092E\u0947\u0902 " + n + " \u0938\u0947 \u091C\u093C\u094D\u092F\u093E\u0926\u093E \u0932\u094B\u0917 \u0939\u0948\u0902, \u091C\u094B \u0939\u092E \u090F\u0915 \u092B\u093C\u093E\u0907\u0932 \u092E\u0947\u0902 \u0932\u0947\u0924\u0947 \u0939\u0948\u0902 \u0909\u0938\u0938\u0947 \u091C\u093C\u094D\u092F\u093E\u0926\u093E \u0939\u0948\u0964 \u0915\u0941\u091B \u092D\u0940 \u0932\u093E\u092F\u093E \u0928\u0939\u0940\u0902 \u0917\u092F\u093E\u0964"],
    (() => {
      const list = "(\\d+(?:, \\d+)*)(?: and (\\d+) more)?";
      const two = "Two columns are headed like 'Allowed to attend' \\((.+?)\\), and it is not clear which one counts\\. Please keep one of them\\.";
      const same = "(?:Row|Rows) " + list + " (?:is|are) the same person with different answers in 'Allowed to attend' \\(Yes on one row, No on another\\)\\. Please keep one row for each person, or make the rows agree\\.";
      const bad = "The 'Allowed to attend' column must hold Yes or No, or be left empty\\. (?:Row|Rows) " + list + " (?:holds|hold) something else \\(a value that is not Yes or No, an error, a formula with no saved result, or a value over 200 characters\\)\\. Please correct (?:it|them)\\.";
      const rows = (l, more) => (l.includes(",") || more ? "\u092A\u0902\u0915\u094D\u0924\u093F\u092F\u093E\u0901 " : "\u092A\u0902\u0915\u094D\u0924\u093F ") + l + (more ? " \u0914\u0930 " + more + " \u0905\u0928\u094D\u092F" : "");
      return [new RegExp("^(?:" + two + " )?(?:" + same + " )?(?:" + bad + " )?Nothing was uploaded\\.$"), (h, l2, m2, l3, m3) => {
        const out = [];
        if (h !== undefined) out.push("\u0926\u094B \u0915\u0949\u0932\u092E\u094B\u0902 \u0915\u0947 \u0936\u0940\u0930\u094D\u0937\u0915 'Allowed to attend' \u091C\u0948\u0938\u0947 \u0939\u0948\u0902 (" + h + "), \u0914\u0930 \u0938\u093E\u092B\u093C \u0928\u0939\u0940\u0902 \u0939\u0948 \u0915\u093F \u0915\u094C\u0928-\u0938\u093E \u0917\u093F\u0928\u093E \u091C\u093E\u090F\u0964 \u0915\u0943\u092A\u092F\u093E \u0909\u0928\u092E\u0947\u0902 \u0938\u0947 \u090F\u0915 \u0939\u0940 \u0930\u0916\u093F\u090F\u0964");
        if (l2 !== undefined) out.push(rows(l2, m2) + " \u090F\u0915 \u0939\u0940 \u0935\u094D\u092F\u0915\u094D\u0924\u093F \u0915\u0940 \u0939\u0948\u0902, \u0914\u0930 'Allowed to attend' \u092E\u0947\u0902 \u0909\u0928\u0915\u0947 \u091C\u0935\u093E\u092C \u0905\u0932\u0917-\u0905\u0932\u0917 \u0939\u0948\u0902 (\u090F\u0915 \u092A\u0902\u0915\u094D\u0924\u093F \u092E\u0947\u0902 Yes, \u0926\u0942\u0938\u0930\u0940 \u092E\u0947\u0902 No)\u0964 \u0915\u0943\u092A\u092F\u093E \u0939\u0930 \u0935\u094D\u092F\u0915\u094D\u0924\u093F \u0915\u0947 \u0932\u093F\u090F \u090F\u0915 \u0939\u0940 \u092A\u0902\u0915\u094D\u0924\u093F \u0930\u0916\u093F\u090F, \u092F\u093E \u092A\u0902\u0915\u094D\u0924\u093F\u092F\u094B\u0902 \u0915\u094B \u090F\u0915 \u091C\u0948\u0938\u093E \u0915\u0930 \u0926\u0940\u091C\u093F\u090F\u0964");
        if (l3 !== undefined) out.push("'Allowed to attend' \u0915\u0949\u0932\u092E \u092E\u0947\u0902 Yes \u092F\u093E No \u0939\u094B\u0928\u093E \u091A\u093E\u0939\u093F\u090F, \u092F\u093E \u0909\u0938\u0947 \u0916\u093E\u0932\u0940 \u091B\u094B\u0921\u093C\u093F\u090F\u0964 " + rows(l3, m3) + " \u092E\u0947\u0902 \u0915\u0941\u091B \u0914\u0930 \u0932\u093F\u0916\u093E \u0939\u0948 (Yes \u092F\u093E No \u0915\u0947 \u0905\u0932\u093E\u0935\u093E \u0915\u094B\u0908 \u092E\u093E\u0928, \u0915\u094B\u0908 \u0924\u094D\u0930\u0941\u091F\u093F, \u092C\u093F\u0928\u093E \u0938\u0939\u0947\u091C\u0947 \u0928\u0924\u0940\u091C\u0947 \u0935\u093E\u0932\u093E \u092B\u093C\u0949\u0930\u094D\u092E\u0942\u0932\u093E, \u092F\u093E 200 \u0905\u0915\u094D\u0937\u0930\u094B\u0902 \u0938\u0947 \u0932\u0902\u092C\u093E \u092E\u093E\u0928)\u0964 \u0915\u0943\u092A\u092F\u093E " + (l3.includes(",") || m3 ? "\u0907\u0928\u094D\u0939\u0947\u0902" : "\u0907\u0938\u0947") + " \u0920\u0940\u0915 \u0915\u0940\u091C\u093F\u090F\u0964");
        out.push("\u0915\u0941\u091B \u092D\u0940 \u0905\u092A\u0932\u094B\u0921 \u0928\u0939\u0940\u0902 \u0939\u0941\u0906\u0964");
        return out.join(" ");
      }];
    })(),
    // ---- written for the stepwise screen and the self-mark window (version 0.18.0): the same list as above
    // A length of time as the server words it ("30 minutes", "1 hour", "2 hours"), in Hindi.
    [/^This session has not started yet\. Please try again (\d+) (minutes?|hours?) before it starts\.$/, (n, u) => "यह सत्र अभी शुरू नहीं हुआ है। कृपया शुरू होने से " + n + (/^hour/.test(u) ? (n === "1" ? " घंटा" : " घंटे") : " मिनट") + " पहले फिर कोशिश कीजिए।"],
    [/^This session started more than (\d+) (minutes?|hours?) ago\. Please ask the Organizer or a co-organizer to mark you present\.$/, (n, u) => "यह सत्र " + n + (/^hour/.test(u) ? (n === "1" ? " घंटा" : " घंटे") : " मिनट") + " से भी पहले शुरू हुआ था। कृपया आयोजक या सह-आयोजक से उपस्थिति दर्ज करने को कहिए।"],
  ],
};
