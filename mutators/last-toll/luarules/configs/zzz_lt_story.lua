-- The Forty-First Answer. Times are seconds relative to the start of each
-- sequence. Each cut names an illustration, speaker, caption and optional cue.
-- Captions also carry the visual beats for the transcript and muted playback.
-- Shots give the time, location at either end of the move and two camera distances.
-- Actors give unit name, anchor, facing, horizontal offsets, enemy flag
-- and optional relative motion {start, finish, dx, dz, altitude}.
return {
    [1] = {
        actors = {
            {"zzz_lt_suit","d",36,0,0,false,{21,25,36,42}},
            {"zzz_votive_deacon","d",-77,-39,18},
            {"zzz_votive_husher","d",105,46,-22},
            {"zzz_lt_lift","c",0},
        },
        title = "Present",
        shots = {
            {0, "c", "c", 740, 340},
            {10, "d", "d", 390, 165},
            {24, "d", "start1", 311, 1450},
        },
        radio = {
            {
                {"Nel", "The lift goes up to the Mercy Basin tram. That's where Forty-One's headed."},
                {"Mara", "Mercy? We evacuated that town yesterday. Keep Cortex away from the lift."},
            },
        },
        insetSeconds = 7,
        recap = "An empty suit walked out at roll call. Build a base, repair the suit and power the freight lift to see where it's going.",
        intro = {
            {0, "seat", "Pip  /  Mara's daughter", "Mum, are you coming to my concert tonight?"},
            {4, "seat", "Deacon Mara Venn", "I promised, didn't I? Save me a seat."},
            {7, "seat", "Pip", "Second row. Our secret knock.", "taps"},
            {10, "roll", "High Cantor Malachor", "Mara, our ships need armor. Take your crew down and restart the mill."},
            {15, "roll", "Mara", "Forty workers present. Ring the bell."},
            {19, "extra", "Sister Nel", "Wait. Forty-one suits answered.", "choir"},
            {22, "extra", "Mara", "Who's in the spare?"},
            {24, "tool", "Nel", "Nobody. It just picked up a wrench. It's walking to the freight lift!"},
            {29, "stairs", "Mara", "Cortex hit the yard! Forty-One's down. Get a repair crew to that suit.", "armor"},
        },
        inset = {
            {0, "route", "Nel", "It's drawing a map in the dust.", "tool"},
            {3, "stairs", "Mara", "I know those steps. They lead to the tram station."},
        },
        close = {
            {0, "stairs", "Nel", "The lift made it up. Forty-One's at the ticket window.", "engine"},
            {5, "route", "Mara", "I signed the evacuation papers myself. That station should be closed."},
            {11, "ticket", "Nel", "Look at the stamp. Someone used this ticket this morning."},
            {15, "ticket", "Mara", "Let's check the passenger records."},
        },
    },
    [2] = {
        actors = {
            {"zzz_lt_train","d",47}, {"zzz_lt_fare","c",20},
            {"corllt","a",0,310,-130,true},
        },
        title = "Return fares",
        shots = {
            {0, "d", "d", 475, 206},
            {9, "a", "b", 1960, 2580},
            {20, "b", "d", 1900, 1140},
        },
        radio = {
            {
                {"The Assessor  /  Cortex salvage", "Cortex has claimed this bridge for scrap. Leave your train on it."},
            },
        },
        insetSeconds = 8,
        recap = "To reach the passenger records, build the Arsenal vehicle factory and repair Turnspit. Escort her across either bridge.",
        intro = {
            {0, "ticket", "Sister Nel", "Where do we find the passenger list?", "tool"},
            {4, "rollpaper", "Mara", "The Fare House keeps a copy of every ticket. It's across the gorge."},
            {9, "rack", "Nel", "Can that old engine still climb the far side?"},
            {14, "rack", "Mara", "Turnspit? She used to haul our whole crew up that hill.", "engine"},
            {20, "route", "Nel", "Cortex has guns on the north bridge. Their planes patrol the south."},
            {26, "route", "Mara", "Build an Arsenal. We'll need tanks to escort her."},
        },
        inset = {
            {0, "rollpaper", "Mara", "Look at the patch on this ticket roll.", "tool"},
            {4, "patch", "Nel", "Seven times eight... That's somebody's homework."},
        },
        close = {
            {0, "rollpaper", "Nel", "Eight thousand return tickets for Mercy. All stamped this morning."},
            {6, "ticket", "Mara", "The machine could print those on a timer."},
            {11, "half", "Nel", "Then who asked for a child's half fare?"},
        },
    },
    [3] = {
        actors = {
            {"zzz_lt_switch","d",0}, {"zzz_lt_jack","d",54,-69,31},
            {"zzz_votive_solar","c",15},
        },
        title = "Below the line",
        shots = {
            {0, "c", "e", 600, 1580},
            {12, "a", "b", 1790, 1950},
            {26, "d", "start1", 640, 2010},
        },
        radio = {
            {
                {"Malachor", "Mercy confirmed the evacuation. I heard the reply myself."},
                {"Mara", "Nel, can you trace that call?"},
                {"Nel", "It came from Cortex. They've been jamming Mercy and answering for them."},
            },
        },
        insetSeconds = 8,
        recap = "Mara sent power from Mercy's pumps to the mill. The town's backup runs out tonight. Restore power before the streets flood.",
        intro = {
            {0, "clock", "Sister Nel", "Cortex painted a red line across the dam and the school clock."},
            {5, "mark", "The Assessor  /  Cortex salvage", "Give me the pumps intact. Saint Vesper can have the first shipment of armor plate."},
            {12, "seats", "Malachor", "Mara, pull up the evacuation form. How many got out?"},
            {17, "empty", "Nel", "Eight thousand seats sent. No count of who got on."},
            {21, "empty", "Mara", "I signed that form. I thought they'd all got out."},
            {26, "mill", "Mara", "I switched the power from the pumps to the mill. Mercy's backup runs out tonight."},
            {33, "mill", "Malachor", "Give the pumps their power back. Run the mill on solar."},
        },
        inset = {
            {0, "lights", "Nel", "A kitchen light! Someone just switched it off again.", "shrine"},
            {4, "dark", "Mara", "They're still rationing power."},
        },
        close = {
            {0, "lights", "Nel", "Mara, I've got your old teacher on the line.", "shrine"},
            {5, "tool", "Forewoman Senn  /  Weak signal", "Venn? Eight thousand of us are trapped down here. Those pumps are keeping us alive."},
            {12, "tool", "Mara", "Hold on, Senn. We'll get through Needle Strait."},
        },
    },
    [4] = {
        actors = {
            {"zzz_lt_plumb","e",90,20,10,false,{0,10,640,0,2}},
            {"zzz_lt_eye","a",20,0,0,true},
        },
        title = "Draught marks",
        shots = {
            {0, "e", "e", 285, 1970},
            {10, "b", "a", 2060, 1510},
            {22, "a", "start1", 750, 1650},
        },
        radio = {
            {
                {"Dockmaster", "Cathedral, can you hit those guns on the far shore?"},
                {"Cathedral", "I can hit a rivet. Send me someone who can see it."},
            },
        },
        insetSeconds = 7,
        recap = "The Assessor needs deeper water to move its barges. Keep Mercy above water. Blind the island tower and silence the guns across the strait.",
        intro = {
            {0, "lead", "Mara", "Plumb, how much water is there under those salvage barges?", "ship"},
            {5, "barge", "Plumb", "None. They're sitting on the bottom. See that red stripe?"},
            {10, "mark", "Plumb", "They'll float when the water reaches that line."},
            {16, "float", "Sister Nel", "I've seen that stripe on the school clock. The Assessor means to flood Mercy."},
            {22, "eye", "Plumb", "Incoming! That island tower's spotting for their guns."},
            {27, "eye", "Mara", "Cut its cable or knock it down. We've got to cross."},
        },
        inset = {
            {0, "blind", "Mara", "They've lost the range.", "watch"},
            {3, "crane", "The Assessor", "Keep the cranes ready. I want the mill intact."},
        },
        close = {
            {0, "barge", "Mara", "Senn, the strait's clear. I'll send a boat for your crew."},
            {5, "mark", "Senn", "And leave the pumps? The lower streets would flood before we even got aboard."},
            {13, "clock", "Senn", "I'd love a night off, Mara. Who's taking my place?"},
        },
    },
    [5] = {
        actors = {
            {"zzz_lt_well","c",15}, {"zzz_lt_sister","c",-20,67,29},
            {"zzz_votive_husher","c",95,-54,14},
        },
        title = "Twenty seconds of quiet",
        shots = {
            {0, "a", "c", 890, 615},
            {8, "c", "c", 1170, 495},
            {19, "c", "d", 710, 3200},
        },
        radio = {
            {
                {"Nel", "Ten seconds. Keep the rig steady. Engines to the east!"},
            },
        },
        insetSeconds = 6,
        recap = "Senn needs a relief crew to keep the pumps running. The radio's jammed. Silence both hammer lines so Nel can hear her through the pipes.",
        intro = {
            {0, "mill", "Mara", "Senn? Say that again. I've lost you.", "armor"},
            {4, "dial", "Malachor", "Cortex jammers. One on each ridge."},
            {8, "dial", "Sister Nel", "Wait. My fork's picking up voices through the pipe.", "choir"},
            {13, "seven", "Nel", "They count to seven. Then the mill hammers drown them out."},
            {19, "mill", "Malachor", "How long do you need the mill quiet?"},
            {23, "seven", "Nel", "Twenty seconds. I want to hear eight."},
        },
        inset = {
            {0, "dial", "Mara", "One hammer down.", "choir"},
            {2.5, "seven", "Nel", "That's Senn counting. Someone's answering her."},
        },
        close = {
            {0, "seven", "Senn  /  Through the pipe", "Seven. Keep your thumb clear. Eight.", "choir"},
            {3, "eight", "Child", "Miss, do I have to stay all night?"},
            {5.5, "patch", "Senn", "Only if we can't find enough fitters."},
            {9, "dial", "Mara", "You're teaching kids to run the pumps?"},
            {12, "roll", "Senn", "Where are my forty trained fitters, Mara?"},
            {15, "roll", "Mara", "Right here. They're my crew."},
        },
    },
    [6] = {
        actors = {
            {"zzz_lt_school","c",0}, {"zzz_lt_suit","c",52,-40,51},
            {"zzz_lt_kite","e",-7,0,0,false,{23,36,-412,2850,125}},
        },
        title = "The school run",
        shots = {
            {0, "c", "c", 730, 395},
            {12, "c", "e", 430, 1420},
            {23, "e", "start1", 2800, 1770},
        },
        radio = {
            {
                {"Child", "Are you taking us to the pump house?"},
                {"Mara", "We're taking you to dinner. We'll handle the pumps."},
            },
        },
        insetSeconds = 8,
        recap = "Senn's pupils are next in line for the night shift. Open a flight path to Windlass School and bring both classes home.",
        intro = {
            {0, "glove", "Child  /  Windlass School", "Miss, that empty suit's here. How did it get all those dents in its thumb?"},
            {6, "cuff", "Senn", "Read the cuff. 'Instruction only.' Ask Mara about that thumb."},
            {12, "class", "Mara", "Forty-One! We all wore that suit when Senn taught us to run the pumps."},
            {18, "class", "Mara", "That first dent's mine. I let go of the valve too soon."},
            {23, "plane", "Kite", "Flak on both sides of the school. I can't get near the roof.", "wing"},
            {29, "plane", "Kite", "Clear either side and I'll take them out, one class at a time."},
        },
        inset = {
            {0, "open", "Kite", "First class aboard. Doors closing.", "wing"},
            {3, "shut", "Kite", "I'm going back for your classmates. I promise."},
        },
        close = {
            {0, "roster", "Mara  /  Crew channel", "We need forty fitters to take the children's shift. Who'll sign?"},
            {5, "blank", "Nel", "Thirty-nine names, Mara. Just yours missing."},
            {9, "seat", "Pip  /  Recording", "Mum, you promised you'd come to my concert. Second row, remember?"},
            {14, "blank", "Mara", "No end time? I won't sign them up for life."},
        },
    },
    [7] = {
        actors = {
            {"zzz_lt_vault","c",80}, {"zzz_lt_clerk","c",30,71,29},
            {"corhlt","a",0,0,0,true}, {"corhlt","b",0,0,0,true},
        },
        title = "Please acknowledge receipt",
        shots = {
            {0, "c", "c", 720, 405},
            {10, "d", "c", 1940, 1630},
            {24, "c", "start1", 3350, 1990},
        },
        radio = {
            {
                {"Clerk", "No reply on file. Six hundred years overdue."},
                {"Mara", "Take it to the junction. Put Malachor on an open channel."},
            },
        },
        insetSeconds = 9,
        recap = "Thirty-nine fitters have volunteered for the pumps. Mara needs the original shift orders to make sure they can leave after eight hours.",
        intro = {
            {0, "hours", "Mara", "Eight hours beside each name. That's all they've agreed to."},
            {5, "hours", "Malachor", "Six centuries on duty. No one ever rang the bell to send us home."},
            {10, "hours", "Mara", "Then let's see who can ring it. Nel, where are the original orders?"},
            {16, "route", "Sister Nel", "The Carbon Vault. There's a copy of every order they ever sent."},
            {24, "vault", "Mara", "Two Cortex guns on the terraces. Take them out. Mind the vault."},
            {31, "rollpaper", "Mara", "Clerk, find our shift orders. First day of the siege.", "tool"},
        },
        inset = {
            {0, "carbon", "Mara", "Here's the form. Something's stuck to it.", "tool"},
            {4, "address", "Sister Nel", "A copy of a message. That's our address. Saint Vesper."},
        },
        close = {
            {0, "directive", "Malachor  /  Open channel", "Saint Vesper Industrial Authority. Emergency personnel directive. Received at 06:17."},
            {6, "directive", "Malachor", "All production is hereby suspended indefinitely."},
            {11, "directive", "Malachor", "All personnel are released from duty."},
            {15, "directive", "Malachor", "Please acknowledge receipt."},
            {19, "locked", "Mara", "You knew we could go home?"},
            {23, "locked", "Malachor", "Only our first foreman could open the original."},
            {27, "idle", "Malachor", "This copy is the first I've seen of it. Stop the mill."},
        },
    },
    [8] = {
        actors = {
            {"zzz_lt_hall","c",0},
            {"zzz_lt_assessor","d",-30,0,0,true,{19,25,-106,129}},
        },
        title = "The last pour",
        shots = {
            {0, "c", "c", 440, 1360},
            {11, "d", "d", 1570, 610},
            {22, "d", "e", 3500, 1810},
        },
        radio = {
            {
                {"Assessor", "Scrap value now exceeds the cost of recovery."},
            },
            {
                {"Mara", "You've counted your own hull."},
                {"Assessor", "Yes."},
            },
        },
        insetSeconds = 7,
        recap = "The mill has stopped. The Assessor is cutting through the levee to float its barges into Mercy. Trap the dredger before it floods the town.",
        intro = {
            {0, "idle", "Sister Nel", "Mara, I can hear something ticking inside the mill."},
            {6, "idle", "Mara", "That's the plate cooling. I used to wonder what it sounded like."},
            {11, "dredger", "Sister Nel", "The Assessor's on the levee. It's digging through!", "engine"},
            {16, "dredger", "Assessor", "Once the basin fills, my barges can collect the mill."},
            {22, "iron", "Mara", "We've got a ladle full of iron. Lure it onto a spillway."},
            {29, "iron", "Malachor", "Right. We'll set its tracks in iron."},
        },
        inset = {
            {0, "iron", "Mara", "Got it. Both tracks are stuck.", "armor"},
            {3, "trapped", "Sister Nel", "The cutters still work! Hit the winches!"},
        },
        close = {
            {0, "trapped", "Sister Nel", "The Assessor's down. Its last cut went right through the levee."},
            {6, "flood", "Mara", "I can see the water from here. It's already at the school gate."},
            {12, "clock", "Senn", "We need all three pumps. Send me those fitters, Mara."},
        },
    },
    [9] = {
        actors = {
            {"zzz_lt_pump","a",15}, {"zzz_lt_pump","b",-15}, {"zzz_lt_pump","c",0},
            {"zzz_lt_car","d",-45},
        },
        title = "Someone to take nights",
        shots = {
            {0, "c", "c", 500, 1130},
            {11, "a", "b", 2650, 2880},
            {25, "d", "start1", 300, 1950},
        },
        radio = {
            {
                {"Senn", "Fifteen coming north? I've got sixteen people to relieve."},
                {"Mara", "I'll take the last place. Let me call Pip first."},
            },
            {
                {"Malachor", "Give me the pen, Mara. I trained on these pumps too. I'll take eight hours."},
                {"Senn", "All right, Malachor. That's forty. Now keep your thumb clear."},
            },
            {
                {"Senn", "Pass me that pen. I'm signing up for the morning shift."},
                {"Malachor", "See you in eight hours, Senn. Mara, you've got a shuttle to catch."},
            },
        },
        insetSeconds = 9,
        recap = "The sea is pouring through the levee. Keep all three pumps running through the change of shift, then escort the old watch back to the school gate.",
        intro = {
            {0, "tool", "Mara", "Senn, how long can you hold on?", "tool"},
            {5, "valve", "Senn", "My hands are so stiff I can't let go of the valve."},
            {11, "lamps", "Sister Nel", "All three pumps are running flat out. The salvage crews are still coming."},
            {18, "route", "Senn", "The Night Car's at the school gate. Send the west and east crews first."},
            {25, "blank", "Mara", "Thirty-nine names. If I take the last spot, can I still catch the shuttle?"},
            {32, "rack", "Senn", "It leaves when we get back. Have you told Pip?"},
        },
        inset = {
            {0, "glove", "Passenger", "Feels odd taking my gloves off.", "move"},
            {4, "lights", "Passenger", "Do you know if the bakery's still there?"},
        },
        close = {
            {0, "rack", "Sister Nel", "All forty through the gate. The water's going down!", "engine"},
            {5, "seat", "Pip  /  Saint Vesper", "Sorry, that seat's taken. My mum's coming."},
            {10, "arrival", "Mara", "You sure you'll know her without her helmet?"},
            {15, "tap", "Mara", "[Three taps on the rail]", "taps"},
            {18, "home", "Pip", "Mum! You're late."},
            {21, "home", "Mara", "What did I miss?"},
            {23, "home", "Pip", "Shh. We're still on the first song."},
            {27, "locked", "Malachor", "The original can stay locked. Every shop has a copy."},
            {31, "tool", "Sister Nel", "Forty-One put its wrench away."},
            {34, "roll", "Sister Nel", "Forty on watch. Even the training suit gets the night off."},
            {39, "hours", "Senn  /  Eight hours later", "Morning, Malachor. Let go of the valve. I've got it."},
        },
    },
}
