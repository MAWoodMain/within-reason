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
            {"zzz_votive_deacon","d",-77,-71,45},
            {"zzz_votive_husher","d",105,86,-22},
            {"zzz_lt_lift","c",0},
        },
        title = "Present",
        shots = {
            {0, "start1", "start2", 900, 1450},
            {10, "d", "d", 585, 208},
            {24, "d", "start1", 311, 1450},
        },
        radio = {
            {
                {"Nel", "It's walking the old tram route."},
            },
        },
        insetSeconds = 7,
        recap = "The hull shops need plate. Forty fitters answered the bell, then an empty suit walked out of the rack. Fix its knee and see where it goes.",
        intro = {
            {0, "seat", "Saint Vesper  /  Recording", "A drawing of a concert hall, taped to the inside of a visor."},
            {4, "seat", "Pip", "Second row. I've put your coat on it."},
            {8, "seat", "Mara", "[Three taps on the rim]", "taps"},
            {10, "roll", "High Cantor Malachor", "The hull shops are down to their last plate. Get the mill turning."},
            {15, "roll", "Deacon Mara Venn", "Forty pressure suits. Forty people. Sign here."},
            {19, "extra", "Sister Nel", "Wait. [One more tuning fork answers.]", "choir"},
            {21.5, "extra", "Mara", "Which one of you signed for a spare?"},
            {24, "tool", "Inspection bay", "An empty suit steps down, takes a wrench and drags its left hand through the door."},
            {30, "stairs", "Mara", "Gantry down! The suit's clear. Look at that knee spark.", "armor"},
        },
        inset = {
            {0, "route", "Forty-One", "The suit scratches a tram route into the dust.", "tool"},
            {3, "stairs", "Mara", "Three little stairs. That shortcut cost me two front teeth."},
        },
        close = {
            {0, "stairs", "Freight lift", "The drums take the strain. Forty-One rides up alone.", "engine"},
            {6, "route", "Mara", "That line serves Mercy. We closed it yesterday."},
            {12, "ticket", "Ticket machine", "Welcome back. Same again?"},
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
                {"Assessor", "I have priced the rails separately. You may keep the sleepers."},
            },
        },
        insetSeconds = 8,
        recap = "The old tram line to Mercy still issues tickets. Get Turnspit across the gorge and check the counter in the Fare House.",
        intro = {
            {0, "ticket", "Freight platform", "A ticket curls out under the suit's glove.", "tool"},
            {4, "rollpaper", "Mara", "There's another one. Oh, there goes the whole roll."},
            {9, "rack", "The Switchback", "Above the gorge, a brass engine hangs by its teeth."},
            {14, "rack", "Mara", "Turnspit. She'll pull a full shift uphill in the rain.", "engine"},
            {20, "route", "Sister Nel", "Shells on the north track. Aircraft on the south. Which end do we push?"},
            {26, "route", "Mara", "Get the brake off first."},
        },
        inset = {
            {0, "rollpaper", "Fare punch", "The punch comes down on a page of a child's arithmetic.", "tool"},
            {4, "patch", "Nel", "Someone's been mending the roll."},
        },
        close = {
            {0, "rollpaper", "Nel", "Eight thousand returns. All stamped this morning."},
            {6, "ticket", "Mara", "That machine runs on a timer."},
            {11, "half", "Nel", "Who asked it for half fare?"},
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
                {"Malachor", "Your certificate says every seat was sent."},
                {"Mara", "I never asked for the stubs."},
                {"Nel", "Look at the return address. Cortex has been answering for the town."},
            },
        },
        insetSeconds = 8,
        recap = "Mara signed away Mercy's power on an empty promise of evacuation. Eight thousand people are still there. Turn the current back on.",
        intro = {
            {0, "clock", "Copper Weir", "A survey stripe crosses the dam, the upstairs windows, the school clock."},
            {5, "mark", "The Assessor  /  Cortex salvage", "Deliver the pumps intact and we will reserve the first shipment of plate for you."},
            {12, "seats", "Evacuation certificate", "Forty columns of seats. Every one stamped DISPATCHED."},
            {17, "empty", "Nel", "The box marked BOARDED is empty."},
            {21, "empty", "Mara", "That's my hand at the bottom."},
            {26, "mill", "Malachor", "Two hammers turning and the pump wheel's dark. Where did you put the power?"},
            {33, "mill", "Mara", "To the mill. You wanted plate."},
        },
        inset = {
            {0, "lights", "Lower terrace", "A kitchen light comes on. A family eating by torchlight reaches up.", "shrine"},
            {4, "dark", "Mara", "Straight back off. Still rationing."},
        },
        close = {
            {0, "lights", "Third terrace", "Kitchen lights come on below the red line.", "shrine"},
            {5, "tool", "Forewoman Senn  /  Weak signal", "Venn? You left my good wrench on the roof."},
            {12, "tool", "Mara", "It's still there."},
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
                {"Dockmaster", "Your orbital approach charts, Captain."},
                {"Cathedral", "Thank you. We'll let you know if we achieve orbit."},
            },
        },
        insetSeconds = 7,
        recap = "The Assessor wants the basin deep enough to float its salvage fleet. Blind the rangefinder and open the strait to Mercy.",
        intro = {
            {0, "lead", "Needle Strait", "A brass sounding weight slips beneath the keel.", "ship"},
            {5, "barge", "Plumb  /  Survey boat", "Grounded. There's a mark on the hull. Let me get you a reading."},
            {10, "mark", "Sister Nel", "That's the stripe on the school clock. Bring the water up to it."},
            {16, "float", "Nel", "That's how deep it wants the school."},
            {22, "eye", "Western shore", "A shell falls beside the Dock. The island tower turns."},
            {27, "eye", "Mara", "Take the eye out. Then we can cross."},
        },
        inset = {
            {0, "blind", "Needle Eye", "The viewfinder goes black.", "watch"},
            {3, "crane", "Assessor", "Lift sequence approved. [A crane unfolds over a model mill.]"},
        },
        close = {
            {0, "barge", "Mara", "Channel clear. We can take your crew out, Senn."},
            {5, "mark", "Senn", "You've got the channel. I've got eight thousand beds below the waterline."},
            {13, "clock", "Senn", "Who's taking nights?"},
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
                {"Nel", "Ten seconds clear. Keep the rig steady."},
            },
        },
        insetSeconds = 6,
        recap = "The pump crew can't leave without relief. Nel hears counting between the hammers. Silence the lines to hear who's down there.",
        intro = {
            {0, "mill", "The Hush", "Every blow sends dust down the listening horn.", "armor"},
            {4, "dial", "Listening Well", "The needle jumps against its stop."},
            {8, "dial", "Sister Nel", "Give me that pipe. I'll lay my fork across it.", "choir"},
            {13, "seven", "Nel", "Somebody's counting. They keep getting to seven."},
            {19, "mill", "Malachor", "How much production will this cost?"},
            {23, "seven", "Nel", "Twenty seconds. If they get to eight."},
        },
        inset = {
            {0, "dial", "Listening Well", "The brass needle settles.", "choir"},
            {2.5, "seven", "Nel", "They've worn the count into the dial."},
        },
        close = {
            {0, "seven", "Senn  /  Through the pipe", "Seven. Keep your thumb clear. Now eight.", "choir"},
            {3, "eight", "Child", "Do we get the night rate?"},
            {5.5, "patch", "Senn", "You get your sums back on Monday. Again from one."},
            {9, "dial", "Nel", "They're learning the startup count."},
            {12, "roll", "Mara", "How many of your class are left, Senn?"},
            {15, "roll", "Senn", "Forty. You've got them."},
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
                {"Child", "Is this the ship that takes us to work?"},
                {"Mara", "This one takes you to breakfast."},
            },
        },
        insetSeconds = 8,
        recap = "Senn is training schoolchildren to take the night watch. Open a flight path and bring both classes out.",
        intro = {
            {0, "glove", "Windlass School", "A child traces the dents in Forty-One's left glove onto a sheet of paper."},
            {6, "cuff", "Child", "There's writing on the cuff. INSTRUCTION ONLY."},
            {12, "class", "Mara", "That's Senn in the middle. That's us. She used to make us practice in that."},
            {18, "class", "Mara", "You couldn't cheat. It weighed twice what we did."},
            {23, "plane", "Kite Steps", "The platform rises out of the fog. Flak bursts around a yellow rescue plane.", "wing"},
            {29, "plane", "Pilot", "I can fit one room at a time. Pick me a side."},
        },
        inset = {
            {0, "open", "Kite", "A pupil holds the door for the next child.", "wing"},
            {3, "shut", "Pilot", "I'm going back for them. Promise."},
        },
        close = {
            {0, "roster", "Mara  /  Crew channel", "I need forty names for the pumps. I'll pass the sheet round."},
            {5, "blank", "Relief roster", "Thirty-nine signatures. Mara's pen hovers over the last box."},
            {9, "seat", "Pip  /  Recording", "The little ones are going first. You can still make our bit."},
            {14, "blank", "Mara", "There's nowhere to put an end time."},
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
                {"Clerk", "One personnel order outstanding. Six hundred years overdue."},
                {"Mara", "Send that one first."},
            },
        },
        insetSeconds = 9,
        recap = "Thirty-nine fitters have signed for relief. Mara needs a handover form with a finishing time. The originals are in the Carbon Vault.",
        intro = {
            {0, "hours", "Relief roster", "Mara rules a second column. Beside every name she writes eight hours."},
            {5, "hours", "Malachor", "The Convocation will ask where you found that form."},
            {10, "ticket", "Mara", "Same place you got yours. Payroll."},
            {16, "route", "Sister Nel", "Hold that card up to the light. The watermark's a rail junction."},
            {24, "vault", "The Carbon Vault", "Two Cortex batteries face the eastern approach."},
            {31, "rollpaper", "The Clerk", "A roll makes one last turn in a little armored printer.", "tool"},
        },
        inset = {
            {0, "carbon", "The Clerk", "The trolley peels two sheets apart.", "tool"},
            {4, "address", "Mara", "Those violet letters. That's our address."},
        },
        close = {
            {0, "directive", "Sender's copy  /  Received 06:17", "SAINT VESPER INDUSTRIAL AUTHORITY   /   EMERGENCY PERSONNEL DIRECTIVE"},
            {6, "directive", "Malachor  /  Open channel", "All production is hereby suspended indefinitely."},
            {11, "directive", "Malachor", "All personnel are released from duty."},
            {15, "directive", "Malachor", "Please acknowledge receipt."},
            {19, "locked", "Mara", "How long have you known?"},
            {23, "locked", "Malachor", "That there was a letter? Since my first day."},
            {27, "idle", "Malachor", "What it said? About as long as you."},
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
                {"Assessor", "Value of recovered metal now exceeds the cost of recovery."},
            },
            {
                {"Mara", "You've counted your own hull."},
                {"Assessor", "Yes."},
            },
        },
        insetSeconds = 7,
        recap = "The Order has heard its release. While the hammers stand still, the Assessor is cutting into the levee. Trap it in the last pour.",
        intro = {
            {0, "idle", "The Long Pour", "A plate hangs from the crane. The hammer stays up."},
            {6, "idle", "Mara", "Hear that? That's the sound a casting makes when it cools."},
            {11, "dredger", "Across the water", "A mountain of buckets and tracks unfolds.", "engine"},
            {16, "dredger", "Assessor", "Cessation of production confirmed. I can begin removal."},
            {22, "iron", "Mara", "It's on the levee. There's one heat left in the ladle."},
            {29, "iron", "Malachor", "I'm listening."},
        },
        inset = {
            {0, "iron", "Levee", "Iron sets around a tread. The dredger tries to lift its foot.", "armor"},
            {3, "trapped", "Assessor", "Amend inventory. One casting bed."},
        },
        close = {
            {0, "trapped", "Assessor", "The shell falls open. Water pours through the cut beneath it."},
            {6, "flood", "Mara", "It's running all the way to the school gate."},
            {12, "clock", "Nel", "The clock still works."},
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
                {"Senn", "Who do I put down for the morning?"},
                {"Mara", "You can leave it blank."},
            },
            {
                {"Malachor", "You'll find my certificate in the same drawer as hers."},
                {"Senn", "She pulls to the left. Keep your thumb clear."},
            },
            {
                {"Senn", "Give me the pen."},
                {"Mara", "Senn signs for the morning."},
            },
        },
        insetSeconds = 9,
        recap = "The sea is coming through the cut. Refit all three pump courts, relieve the crews and get the last Night Car to the school gate.",
        intro = {
            {0, "tool", "Mercy Basin", "Senn puts a wrench on the rail and hooks her thumb out of the way.", "tool"},
            {5, "valve", "Senn", "She pulls to the left. Keep your thumb clear."},
            {11, "lamps", "Night watch", "Three lamps tick down to red. The salvage machines still have their last work order."},
            {18, "route", "Night Car", "Change at School Gate for the last orbital shuttle."},
            {25, "blank", "Mara", "Thirty-nine coming down. I can stay for the fortieth."},
            {32, "rack", "Senn", "Bring the car round. We'll count you when you get here."},
        },
        inset = {
            {0, "glove", "Night Car", "A passenger folds her gloves, unfolds them, folds them again.", "move"},
            {4, "lights", "Passenger", "Do you know if the bakery's still there?"},
        },
        close = {
            {0, "rack", "School Gate", "The last car passes through. The gauge drops below the red stripe.", "engine"},
            {5, "seat", "Saint Vesper", "The concert has started. A coat lies across the seat beside Pip."},
            {10, "arrival", "Second row", "A woman slips into the row without a helmet. Pip looks past her, searching the door."},
            {15, "tap", "Mara", "[Three taps on the rail]", "taps"},
            {18, "home", "Pip", "You're late."},
            {21, "home", "Mara", "I know."},
            {23, "home", "Pip", "We're still on the first one."},
            {27, "locked", "Beneath the Second Bell", "One unread message. Three attempts remain."},
            {31, "tool", "Training room", "Forty-One hangs up its wrench."},
            {34, "roll", "Sister Nel", "Forty. [She leaves a space. This time, silence.]"},
            {39, "hours", "The Forty-First Answer  /  Within Reason", "Eight hours later, Senn comes back."},
        },
    },
}
