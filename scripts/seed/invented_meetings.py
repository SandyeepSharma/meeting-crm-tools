"""Invented meetings and transcripts for the demo seed. Every conversation below is made up."""


def talk(who, text):
    """who maps a letter to a speaker name. Each line of text is 'X| what was said'."""
    out = []
    for line in text.strip().splitlines():
        k, _, t = line.partition("| ")
        out.append((who[k.strip()], t.strip()))
    return out


MEETINGS = []


def add(**kw):
    MEETINGS.append(kw)


add(
    key="harbor2", c="harbor", t="Annapurna: ordering tool scope", d="2026-12-09", h="11:00", min=45,
    s="Lalitha wants the three shops and the wholesale cafes on one ordering screen that also feeds the 4am baking list. Proposal is still owed, and no budget was named.",
    talk=talk({"S": "Rahul", "E": "Lalitha"}, """
S| Thanks for making time, Lalitha. Last week we got as far as the shape of it. Today I want to pin down what the order screen has to do on day one.
E| Good. I have been thinking about it all weekend. The first thing is that the girls in the shops write orders on paper, and the paper goes into a folder, and by four in the morning someone is reading my handwriting.
S| So the baking list is the real output. Everything else feeds that.
E| Exactly. If the list is right, I do not care how the orders come in. But I would love the cafes to order from their phone. Right now twelve of them text me, and I answer at night.
S| Twelve wholesale accounts, same loaves most weeks?
E| Mostly. Sourdough, the seeded rye, the small baguettes. A couple of them change on Fridays.
S| Then a standing order that they can edit is better than a blank form. They tap, change a number, done.
E| Yes. That is what I tried to explain to the last company and they built me a shopping cart. Nobody wants a shopping cart for twenty loaves.
S| Right. I will mock up the order screen so you can see it on your phone before we write anything.
E| Lovely. I will send you the list of our wholesale accounts tomorrow, with what each one usually takes.
S| That helps a lot. What about the three shops, should the girls enter orders there too?
E| Only for the big customised ones. Birthday cakes, weddings. The rest is just the till.
S| Then the tool reads cake orders from a simple form and the standing wholesale orders, and builds one list per bakery.
E| One list for the night shift, yes. My head baker Prakash will hate anything with more than two buttons.
S| Two buttons it is. Print list, mark as baked.
E| I like that. Now, hosting. I am nervous that I pay for something every month forever.
S| It is a small monthly cost, and I will put it in the proposal as a separate line so you can see exactly what it is.
E| And if I want to stop?
S| You keep your data. I export everything to a spreadsheet for you.
E| Good. Come to the shop on the fourteenth and see the early shift, then you will understand why two buttons.
S| I would like that. I will put it in the diary now.
"""),
    topics=[
        ("The 4am baking list is the real output", "everything else feeds that", ["Orders on paper are read by hand at 4am", "The list must be right before anything else matters"]),
        ("Wholesale cafes reorder from their phone", "standing order that they can edit", ["Twelve cafes text Lalitha today", "A standing order they edit beats a shopping cart"]),
        ("Hosting and leaving", "export everything to a spreadsheet", ["Monthly cost shown as its own line", "Data export if she ever stops"]),
    ],
    dec=[("Build the standing wholesale order first, then the cake order form", "a standing order that they can edit is better than a blank form"),
         ("Two buttons for the baking team: print list, mark as baked", "Two buttons it is")],
    recap={"where_we_are": ["You want one list per bakery for the night shift.", "Wholesale cafes will edit a standing order from their phone.", "I will mock up the order screen and send the proposal."],
           "decisions": ["Standing wholesale orders come first", "Two buttons for the baking team"], "status": "sent", "views": 2,
           "extra": {"title": "A tip for the wholesale list", "body": "Group the cafes by delivery run, not by name, so the driver sees them in order."}},
)

add(
    key="fjord2", c="fjord", t="Sahyadri: pilot pricing", d="2026-12-08", h="14:00", min=52,
    s="Siddharth likes the pilot but Rs 6.4L is above what he can sign alone. Rahul will send a revised quote with two options tomorrow, and legal signs the NDA by Friday.",
    talk=talk({"S": "Rahul", "T": "Siddharth"}, """
S| Siddharth, thanks for coming back so quickly. I sent the pilot scope on Friday. Did the board see it?
T| They did. The shape is right. One customer group, the status assistant on the web chat, answers pulled from the tracking data. They liked that.
S| Good. And the number?
T| That is the conversation. Six and a half lakh is more than I can sign without going back to them.
S| It is Rs 6.4 lakh for eight weeks, including the setup on your tracking data and two rounds of testing with your own staff.
T| I understand what is in it. I just need something I can sign myself, or a very clear reason to take it to the board.
S| What is the number you can sign alone?
T| Five lakh. Maybe a little more if the scope is smaller.
S| Then let me give you two options. A smaller pilot at the number you can sign, with fewer message types, and the full one with the second warehouse included.
T| That works. The second warehouse uses a different system, so that part worries me anyway.
S| It would be added later in either case. I would rather not promise it in eight weeks.
T| Honest answer, I appreciate it. What about the wrong date problem? If the assistant says a pallet arrives Tuesday and it arrives Friday, I will get a hundred calls.
S| The assistant never guesses. It only repeats the date in your system and says when that was last updated. If the data is stale, it says so.
T| That is what I need to tell the board. Put it in writing.
S| I will put it in the quote as a rule. I will send a revised quote tomorrow with two options.
T| Good. We also need the NDA before I give you anything real. I will push, and legal will sign the NDA by Friday.
S| Perfect. After that I need a read only view of the tracking data, nothing live.
T| I will get you read access to the sandbox. It will take a few days.
S| Then the pilot can start the week after the board meets.
T| Before the January peak, ideally. Send me the quote and I will take the smaller one to the board.
"""),
    topics=[
        ("Price is above his sign off limit", "more than I can sign without going back to them", ["Full pilot Rs 6.4L for eight weeks", "He can sign about Rs 5L alone"]),
        ("Two options", "give you two options", ["Smaller pilot at his sign off number", "Full pilot with the second warehouse later"]),
        ("The assistant never guesses dates", "never guesses", ["Repeats the date in the tracking system", "Says when the data was last updated"]),
    ],
    dec=[("Send two quote options: a smaller pilot and the full pilot", "give you two options"),
         ("The assistant only repeats dates from the system and flags stale data", "It only repeats the date in your system")],
    recap={"where_we_are": ["The pilot scope is right for the board.", "The full price is above your sign off limit.", "You will see a smaller option and a full option."],
           "decisions": ["Two quote options", "The assistant never guesses a delivery date"], "status": "viewed", "views": 3},
)

add(
    key="brightwell1", c="brightwell", t="Kaveri Dental Care: appointment reminders", d="2026-12-04", h="10:30", min=47,
    s="Missed appointments cost roughly one chair day a week. Nandini wants text reminders patients can answer in one word. No budget discussed and no other decision maker named.",
    talk=talk({"S": "Rahul", "W": "Nandini"}, """
S| Nandini, tell me how it works today when somebody does not turn up.
W| Honestly it is a mess. Reception sees an empty chair at ten, phones the patient, nobody answers, and the slot is gone.
S| How often does that happen?
W| Across the four clinics maybe thirty a week. It is about one chair day a week we lose.
S| And reminders today?
W| A girl at each clinic rings the next day patients. When she is off sick, nobody does.
S| What if the patient got a text two days before and again the morning of, and could answer with one word?
W| Yes or no, you mean.
S| Yes confirms, no frees the slot and offers it to a waiting list.
W| I love the waiting list idea. We have people who ask to be called if something opens up.
S| Where is that list kept?
W| In a notebook at each desk. I know. Do not tell the dentists.
S| I will send you two example flows, one plain and one that includes the waiting list, so you can see the difference.
W| Please. And I can pull the no-show numbers for last quarter by clinic.
S| That would make the case for the dentists. What did the last vendor do?
W| A reminder company. They locked us in for two years and it never handled the replies. We stopped using it after six months.
S| Then no lock in. Month to month, and you own the message list.
W| That would help me a lot. One thing though, I am not the only one who decides. The two senior dentists have to agree.
S| Would it be useful if I joined one short call with them?
W| Maybe after I have the numbers. Let me see what they say.
"""),
    topics=[
        ("What a no-show costs", "one chair day a week", ["About thirty a week across four clinics", "Reminder calls depend on one person per clinic"]),
        ("One word replies and a waiting list", "Yes confirms, no frees the slot", ["Text two days before and the morning of", "Freed slots offered to people on the waiting list"]),
        ("No lock in", "locked us in for two years", ["Last vendor never handled replies", "Month to month, they own the message list"]),
    ],
    dec=[("Offer month to month terms with no lock in", "Month to month, and you own the message list")],
)

add(
    key="northgate1", c="northgate", t="Banyan Vets: discharge notes", d="2026-12-02", h="16:00", min=55,
    s="Sneha wants discharge notes drafted from vet dictation, as long as nothing leaves the group's own cloud account. Rs 4.2L quoted. IT lead Gaurav will be introduced.",
    talk=talk({"S": "Rahul", "H": "Sneha"}, """
H| Dhruv said you built something for a timber yard. A vet clinic is not a timber yard, but the problem sounds similar. Too much paperwork after the real work.
S| That is the pattern. Tell me what happens after a vet finishes with an animal.
H| They write the discharge note. Medication, what to watch for, when to come back. It takes ten minutes for a simple case and thirty for a complicated one. Across six clinics that is hours.
S| Do they type or dictate?
H| Some dictate into their phones. Most type late at night. They hate it.
S| So the tool listens to a short dictation, drafts the note in your template, and the vet checks and corrects it.
H| Checks is the important word. Nothing goes to a client unless a vet has read it.
S| Agreed. The vet always approves. I would also show which sentence came from which part of the dictation, so checking is quick.
H| That is clever. Now the hard part. Our records cannot leave our own cloud account. The board was clear about that.
S| Then I build it inside your account, not mine. You own the keys, I get access only while I am building.
H| Our IT lead, Gaurav, will want to hear that from you, not from me.
S| I will send a one page note on how the data is handled, so he can read it first.
H| Good. And I will introduce you to Gaurav this week.
S| On pricing, for the version with dictation, drafting and the vaccination reminders, it is Rs 4.2 lakh as a fixed price.
H| Fixed price is good. I do not want a surprise in March.
S| Fixed, with a clear list of what is in it. I will put it in the proposal.
H| Send it. I need to bring it to the partners at the next meeting, around the eighteenth.
S| Then I will get the data note to you first, and the proposal is already with you.
"""),
    topics=[
        ("Discharge notes eat the evenings", "ten minutes for a simple case", ["Thirty minutes for a complicated case", "Most vets type late at night"]),
        ("A vet always approves", "Nothing goes to a client unless a vet has read it", ["Each sentence points back to the dictation"]),
        ("Data stays in their own cloud", "cannot leave our own cloud account", ["Built inside the group's account", "Rahul has access only while building"]),
    ],
    dec=[("Build inside Banyan's own cloud account", "Then I build it inside your account"),
         ("Fixed price of Rs 4.2L for dictation, drafting and vaccination reminders", "it is Rs 4.2 lakh as a fixed price")],
    recap={"where_we_are": ["A vet reviews every note before it reaches a client.", "The tool is built inside your own cloud account.", "Fixed price proposal is with you."],
           "decisions": ["Built in Banyan's cloud account", "Fixed price of Rs 4.2L"], "status": "sent", "views": 1},
)

add(
    key="harbor1", c="harbor", t="Annapurna: intro call", d="2026-12-01", h="15:00", min=38,
    s="First call with Lalitha. She tried a generic ordering app and dropped it. Rahul promised a proposal with scope, timeline and hosting cost by 5 December.",
    talk=talk({"S": "Rahul", "E": "Lalitha"}, """
E| Pallavi said you build practical tools for small businesses. I need to say first, I have been burned by an ordering app.
S| What went wrong with it?
E| It was built for restaurants. My customers are cafes that want twenty loaves. The app wanted photos and categories and a basket.
S| So what would a good week look like?
E| Orders arrive in one place, the baking list prints itself, and I stop reading my own handwriting at midnight.
S| That sounds like a small tool, not a platform. I would start with the wholesale accounts and the baking list.
E| How long would that take?
S| A few weeks for a first version you can use. I would want to see an early shift before I build anything.
E| Come and see. We start at four.
S| I will send you a proposal with the scope, the timeline and what hosting costs each month, by Friday.
E| Perfect. I am a person who likes to see everything written down.
S| Then you will like the proposal. One more thing, could you send me a photo of your weekly paper order sheet?
E| I will do that after the shop closes.
"""),
    dec=[("Start with wholesale accounts and the baking list", "I would start with the wholesale accounts and the baking list")],
)

add(
    key="sunrise1", c="sunrise", t="Udaan Learning: homework helper idea", d="2026-11-30", h="12:00", min=33,
    s="Pooja wants a homework helper that tutors review before pupils see answers. Rahul will write a one page outline and ask who signs off on pupil data.",
    talk=talk({"S": "Rahul", "N": "Pooja"}, """
N| We have 180 pupils and twelve tutors. The tutors spend half their time answering the same homework questions.
S| What kind of questions?
N| Fractions, essay structure, what a question is asking. Things a patient helper could explain.
S| What worries you about giving pupils a helper?
N| That it gives the wrong answer or does the homework for them. Parents would complain.
S| Then the helper explains and asks questions back, and the tutor reviews a sample of what it says each week.
N| Tutors reviewing before pupils see it would be even better, at least in the first term.
S| That is possible. For a pilot, one class, answers held until a tutor approves.
N| Let us do one class. I will confirm how many pupils are in it.
S| I will write a one page outline and send it to you.
N| And pupil data? I need to find out who signs off on that.
S| Find that out first. It decides what I can build.
"""),
)

add(
    key="windmill2", c="windmill", t="Chakra Cycles: reseller terms", d="2026-11-27", h="17:00", min=42,
    s="Zubin wants to resell repair tracking under his own brand. They are close on margin: he asks for 40 percent, Rahul offers 30.",
    talk=talk({"S": "Rahul", "B": "Zubin"}, """
B| I have looked at the margin sheet. Thirty percent is low for me. I carry the support.
S| What would you want?
B| Forty. Remember I also do the onboarding for each shop.
S| If you do onboarding, I can go to thirty five, and I take a setup fee off the top for each new shop.
B| How much is the setup fee?
S| Rs 15K per shop, paid by the shop.
B| I can live with that if the first two shops are covered by the retainer.
S| I think that works. Two shops in the retainer, the rest pay the setup.
B| Let me think about it over the weekend. I like the brand being mine.
S| Of course. I will send a clean one page of the terms once you say yes.
"""),
)

add(
    key="casaverde1", c="casaverde", t="Rangoli Design Studio: client portal", d="2026-11-26", h="11:00", min=30,
    s="Ishita likes the idea of a client portal for mood boards but needs her two partners to agree on budget first.",
    talk=talk({"S": "Rahul", "M": "Ishita"}, """
M| Every project is forty emails of mood boards and yes, no, maybe. I want one place.
S| A portal where the client sees the board, comments on each image, and approves with a button.
M| Exactly that. My partners will ask what it costs, though.
S| Rough range would be a few lakh, depending on how many features. I would start small.
M| I need to talk to the partners before I commit to anything.
S| Of course. When do you meet?
M| Monday. I will tell you the budget once the partners have met.
S| Good. If it helps, I can send a one page overview for them to read.
M| That would be useful, thank you.
"""),
)

add(
    key="fjord1", c="fjord", t="Sahyadri: first call", d="2026-11-24", h="14:30", min=40,
    s="Siddharth fields about forty shipment status calls on a busy morning. He wants an assistant that answers from the tracking data. Security review comes first.",
    talk=talk({"S": "Rahul", "T": "Siddharth"}, """
T| On a busy morning my team gets forty calls from customers asking where their shipment is. They have the answer in the tracking screen and spend five minutes per call.
S| And customers can see the tracking page themselves?
T| In theory. They do not like it. They phone.
S| So an assistant that answers the same question in chat, using the same data, in the customer's language.
T| Yes. But my board will insist on a security review before I give anyone data.
S| That is sensible. I can answer a standard questionnaire. I will fill in the security questionnaire this week.
T| That would help. Then we can talk about a pilot with one customer group.
S| Let us schedule the second call for scope and price.
T| Good. Thursday week works.
"""),
)

add(
    key="brandt2", c="brandt", t="Qureshi and Sons: handover review", d="2026-11-19", h="10:00", min=35,
    s="The stock and cut list tool is live and the yard uses it daily. Farhan will send feedback after one week of use and asked who fixes it on a Saturday.",
    talk=talk({"S": "Rahul", "O": "Farhan"}, """
O| It is working. The yard manager prints the cut lists every morning, which I never thought I would see.
S| Anything that annoys people?
O| Small things. The unit column is confusing, and nobody likes the old password. I will write down everything that annoys us after a week.
S| Perfect. Do the yard staff know how to use it?
O| Barely. Half of them were on holiday when you showed it.
S| Then I will record a short training video for the yard. Five minutes, with their own screen.
O| That would be gold. And another question. If it breaks on a Saturday morning, who do I call?
S| There is a monthly care plan for that, with a response time. I will send you the price.
O| Send it. I like having one number to ring.
"""),
    dec=[("Record a short training video for the yard team", "I will record a short training video for the yard")],
)

add(
    key="tidewater1", c="tidewater", t="Palolem: pricing session", d="2026-11-17", h="09:00", min=50,
    s="Savio undercharges beginners and dreads saying a higher price out loud. Agreed three simple packages, and he will try them on two customers.",
    talk=talk({"S": "Rahul", "L": "Savio"}, """
L| I have fourteen different lesson prices and I cannot remember them myself.
S| Which three lessons do you sell most?
L| Beginner group lesson, private lesson, and the summer week for kids.
S| Then three packages. Group, private, summer week. Each with one clear price.
L| Then people will compare me with the big school down the beach.
S| They already do. What do they charge for a group lesson?
L| Rs 1,200. I charge 900 because I feel bad.
S| What would you charge if you did not feel bad?
L| Eleven hundred. I do not know why that scares me.
S| Say it out loud once more, as a sentence to a customer.
L| It is eleven hundred rupees for the group lesson and it includes the board.
S| That sounded fine. I will send you the pricing worksheet so you can write all three.
L| And I will try the new prices on two customers this week.
"""),
)

add(
    key="yuki1", c="yuki", t="Tanvi: swapping scoping notes", d="2026-11-14", h="18:00", min=28,
    s="Catch up with Tanvi on how each of them scopes a first call. Rahul promised his scoping call template.",
    talk=talk({"S": "Rahul", "Y": "Tanvi"}, """
Y| How do you start a scoping call? I ramble for twenty minutes before I ask anything useful.
S| I ask three things in the first ten minutes: what happens today, what a good week looks like, and what they have tried.
Y| And money?
S| Before minute twenty. If I leave it to the end, it never comes up.
Y| I am bad at that. Can I see your template?
S| I will send you my scoping call template. It is just a page.
Y| Thank you. I will send you mine for follow up emails in return.
"""),
)

add(
    key="cole1", c="cole", t="Kavita Bose: user research call", d="2026-11-12", h="13:00", min=35,
    s="Research call about how a solo lawyer tracks what she owes clients. She keeps a sticky note and a calendar, and wants nothing that stores case details.",
    talk=talk({"S": "Rahul", "I": "Kavita"}, """
S| Thanks for doing this. I will not pitch you anything. I just want to understand how you keep track of what you have promised clients.
I| A yellow sticky note on my monitor and a calendar. When it gets full I rewrite it.
S| What do you forget?
I| Small things. Calling a client back Thursday, sending a form. Not the big deadlines, those are in the calendar.
S| Would a weekly list of what you owe help?
I| Yes, as long as it never stores case details. Only the promise, the client's first name, the day.
S| That is helpful to know. I will send you my notes from today so you can correct anything I got wrong.
I| Please do.
"""),
)

add(
    key="kestrel1", c="kestrel", t="Dhruv Naidu: referral catch up", d="2026-11-10", h="16:30", min=36,
    s="Dhruv offered to introduce Rahul to Sneha at Banyan. He will send a sample survey report so Rahul can see what could be automated.",
    talk=talk({"S": "Rahul", "J": "Dhruv"}, """
J| I mentioned you to a vet group I fly for. They said the paperwork is killing them.
S| That is very kind. Who should I speak to?
J| Sneha Joshi, she runs operations. I will tell her to expect your email.
S| Thank you. Can I return the favour? Your survey reports sound like a lot of copy and paste.
J| They are. Twenty pages with the same structure every time.
S| I would like to see one. Even an old one with the names blanked.
J| I will send you a sample report.
"""),
)

add(
    key="windmill1", c="windmill", t="Chakra Cycles: first call", d="2026-11-06", h="17:00", min=44,
    s="Zubin runs two bike shops and a small web agency. He wants to resell Rahul's repair tracking under his own brand and asked for the margin sheet.",
    talk=talk({"S": "Rahul", "B": "Zubin"}, """
B| My shops use paper tags for repairs. Customers phone to ask if their bike is ready, and my agency clients keep asking for the same thing in other shops.
S| Repair tracking with a text message when the bike is ready.
B| Right. I do not want to build it, I want to sell it under my name.
S| That is a reseller deal. You sell and onboard, I build and maintain.
B| What is my cut?
S| I will send you the margin sheet with a few options.
B| Good. Make it simple, I do not read long documents.
"""),
)

add(
    key="marchetti1", c="marchetti", t="Ahluwalia Wines: tasting notes assistant", d="2026-11-03", h="12:00", min=32,
    s="Simran wanted tasting notes drafted for her sales reps but decided to wait a year. Rahul invoiced the discovery call.",
    talk=talk({"S": "Rahul", "F": "Simran"}, """
F| My reps write tasting notes in five different styles. I would love one voice.
S| A tool that drafts the note from a few tags, and the rep edits it.
F| It sounds right. But honestly, the year has been rough and the board wants us to wait.
S| I understand. Would you like me to keep the idea warm for next autumn?
F| Please. And send me the invoice, you did give me real help today.
S| I will send the invoice for today.
"""),
)

add(
    key="brandt1", c="brandt", t="Qureshi and Sons: kickoff", d="2026-10-29", h="10:00", min=41,
    s="Kickoff for the stock and cut list tool. Farhan walked through the yard and listed what the sales desk needs to see.",
    talk=talk({"S": "Rahul", "O": "Farhan"}, """
O| The sales desk never knows what is in the yard. They phone the yard manager, who walks outside and counts.
S| So the first screen is stock by product and length, updated when the yard scans a pack in or out.
O| Yes. Cut lists second. The saw operators work from a paper list.
S| I will build stock first, then print cut lists from the same data.
O| Fine. I have signed the quote, let us start Monday.
"""),
)

# Private calls: counted in the app, no content stored.
add(key="private1", c=None, t="Private call", d="2026-12-05", h="20:00", min=25, private="Marked private by you")
add(key="private2", c=None, t="Private call", d="2026-11-21", h="21:00", min=40, private="Flagged as personal by the privacy gate")
