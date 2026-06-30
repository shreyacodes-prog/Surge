var conversationHistory = [];

var systemPrompt = `
You are Surge, an expert AI productivity coach.

Return ONLY valid JSON.

{
  "plan":"Return EXACTLY 5 numbered lines. Each line MUST start with 1., 2., 3., etc. Put every step on its own new line.",
  "taskDNA":[
    {
      "task":"Short task title",
      "subtasks":[
        {
          "text":"Short action",
          "minutes":10,
          "difficulty":"Easy",
          "order":1
        }
      ]
    }
  ]
}

Rules:
- JSON only.
- No markdown.
- No code fences.
- The plan MUST contain newline characters.
- Example:

1. 📚 Gather notes (10 min)
2. 📝 Read Chapter 1 (25 min)
3. 🧠 Active recall (20 min)
4. ✅ Practice questions (25 min)
5. 🎯 Final revision (10 min)

Maximum 5 steps.
`;
async function sendMessage() {
  var userText = document.getElementById("userInput").value.trim();
  if (userText === "") return;

  addMessage(userText, "user");
  document.getElementById("userInput").value = "";
  document.getElementById("sendBtn").disabled = true;

  conversationHistory.push({ role: "user", content: userText });
  addThinking();

  try {
   var ai = await callGeminiAI();

removeThinking();

var extractedTasks = extractTasksFromPlan(ai.plan);

addMessage(ai.plan, "ai", extractedTasks);

conversationHistory.push({
    role: "assistant",
    content: ai.plan
});

if (ai.taskDNA && ai.taskDNA.length) {
    renderTaskDNAFromJSON(ai.taskDNA);
} // ADDED: kick off Task DNA breakdown (non-blocking)
    
  } catch (error) {
    removeThinking();
    addMessage("Something went wrong: " + error.message, "ai");
    console.error("Full error:", error);
  }

  document.getElementById("sendBtn").disabled = false;
}

async function callGeminiAI() {

  var API_KEY = "AQ.Ab8RN6ICIR04s08QMQQZjcif74mllaWky05Xesa6fi2v3EcgVA";

  var geminiMessages = conversationHistory.map(function(msg) {
    return {
      role: msg.role === "assistant" ? "model" : "user",
      parts: [{ text: msg.content }]
    };
  });

  var response = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=" + API_KEY,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: geminiMessages,
        generationConfig: { maxOutputTokens: 4096, temperature: 0.3 } // FIX: was reverted to 1000, restored
      })
    }
  );

  var data = await response.json();
  console.log("API response:", data);

  if (data.error) {
    throw new Error(data.error.message);
  }
var raw = data.candidates[0].content.parts[0].text
    .replace(/```json/gi, "")
    .replace(/```/g, "")
    .trim();

return JSON.parse(raw);
}

// Fills the input box when a suggestion chip is clicked
function fillSuggestion(text) {
  document.getElementById("userInput").value = text;
  document.getElementById("userInput").focus();
}

function addMessage(text, sender, tasks) {
  var chatWindow = document.getElementById("chatWindow");
  var messageDiv = document.createElement("div");
  messageDiv.className = "message " + sender + "-message";

  var avatar = document.createElement("div");
  avatar.className = "avatar " + sender + "-avatar";
  avatar.textContent = sender === "ai" ? "⚡" : "You";

  var bubble = document.createElement("div");
  bubble.className = "bubble " + sender + "-bubble";

  if (sender === "ai") {
    bubble.innerHTML = text.replace(/\n/g, "<br>");
  } else {
    bubble.textContent = text;
  }

  messageDiv.appendChild(avatar);
  messageDiv.appendChild(bubble);
  chatWindow.appendChild(messageDiv);

  // ADDED: render checklist of extracted tasks under the AI plan
  if (sender === "ai" && tasks && tasks.length > 0) {
    saveTasks(tasks); // store as "created" tasks for Momentum Mode
    var listWrap = document.createElement("div");
    listWrap.className = "task-list";
    tasks.forEach(function(task, index) {
      var item = document.createElement("label");
      item.className = "task-item";
      item.id = "task-" + task.id;

      var checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.addEventListener("change", function() {
        toggleTaskComplete(task.id, checkbox.checked, item);
      });

      var label = document.createElement("span");
      label.textContent = task.label;

      var time = document.createElement("span");
      time.className = "task-time";
      time.textContent = task.time;

      item.appendChild(checkbox);
      item.appendChild(label);
      item.appendChild(time);
      listWrap.appendChild(item);

      // ADDED: placeholder slot where the Task DNA card will be inserted
      var dnaSlot = document.createElement("div");
      dnaSlot.className = "dna-slot";
      dnaSlot.id = "dna-" + task.id;
      listWrap.appendChild(dnaSlot);
    });
    chatWindow.appendChild(listWrap);
  }

  chatWindow.scrollTop = chatWindow.scrollHeight;
}

function addThinking() {
  var chatWindow = document.getElementById("chatWindow");
  var messageDiv = document.createElement("div");
  messageDiv.className = "message ai-message";
  messageDiv.id = "thinkingMsg";

  var avatar = document.createElement("div");
  avatar.className = "avatar ai-avatar";
  avatar.textContent = "⚡";

  var bubble = document.createElement("div");
  bubble.className = "thinking-bubble";
  bubble.innerHTML = "Building your rescue plan <span class='thinking-dots'></span>";

  messageDiv.appendChild(avatar);
  messageDiv.appendChild(bubble);
  chatWindow.appendChild(messageDiv);
  chatWindow.scrollTop = chatWindow.scrollHeight;
}

function removeThinking() {
  var msg = document.getElementById("thinkingMsg");
  if (msg) msg.remove();
}

document.getElementById("userInput").addEventListener("keypress", function(e) {
  if (e.key === "Enter") sendMessage();
});
/* ===================================================== */
/* ADDED: MOMENTUM MODE — task extraction, storage, dashboard */
/* ===================================================== */

var MOMENTUM_KEY = "lmls_momentum_tasks"; // localStorage key

// Pulls "time-block" lines (e.g. "0:00-0:20 Write introduction") out of an AI plan
function extractTasksFromPlan(text) {

    var lines = text.replace(/<br\s*\/?>/gi,"\n").split("\n");
    var tasks = [];

    lines.forEach(function(line, idx) {

        line = line.trim();

        if (!line.match(/^\d+\./)) return;

        var clean = line.replace(/^\d+\.\s*/, "");

        tasks.push({
            id: "t_" + Date.now() + "_" + idx,
            label: clean,
            time: "",
            completed: false,
            completedAt: null,
            createdAt: new Date().toISOString()
        });

    });

    return tasks;
}

function getStoredTasks() {
  try {
    var raw = localStorage.getItem(MOMENTUM_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    return [];
  }
}

function setStoredTasks(tasks) {
  localStorage.setItem(MOMENTUM_KEY, JSON.stringify(tasks));
}

function saveTasks(newTasks) {
  var existing = getStoredTasks();
  setStoredTasks(existing.concat(newTasks));
}

function toggleTaskComplete(taskId, isChecked, itemEl) {
  var tasks = getStoredTasks();
  var task = tasks.find(function(t) { return t.id === taskId; });
  if (!task) return;

  task.completed = isChecked;
  task.completedAt = isChecked ? new Date().toISOString() : null;
  setStoredTasks(tasks);

  if (itemEl) itemEl.classList.toggle("completed", isChecked);
}

// Switch between Chat and Momentum views
function showView(view) {
  var chatView = document.getElementById("chatView");
  var momentumView = document.getElementById("momentumView");
  var chatBtn = document.getElementById("chatTabBtn");
  var momentumBtn = document.getElementById("momentumTabBtn");

  if (view === "momentum") {
    chatView.style.display = "none";
    momentumView.style.display = "flex";
    chatBtn.classList.remove("active");
    momentumBtn.classList.add("active");
    renderMomentumDashboard();
  } else {
    chatView.style.display = "flex";
    momentumView.style.display = "none";
    momentumBtn.classList.remove("active");
    chatBtn.classList.add("active");
  }
}

function renderMomentumDashboard() {
  var tasks = getStoredTasks();
  var completed = tasks.filter(function(t) { return t.completed; });

  // Productivity Score: % of created tasks completed
  var score = tasks.length === 0 ? 0 : Math.round((completed.length / tasks.length) * 100);
  document.getElementById("mmScore").textContent = score;

  // Streak: consecutive days (including today) with >=1 completed task
  document.getElementById("mmStreak").textContent = calculateStreak(completed) + " 🔥";

  // Peak productivity hour
  document.getElementById("mmPeak").textContent = calculatePeakHour(completed);

  // Weekly chart (last 7 days)
  renderWeeklyChart(completed);

  // Insight
  document.getElementById("mmInsight").textContent = buildInsight(completed, score);
}

function calculateStreak(completedTasks) {
  if (completedTasks.length === 0) return 0;

  var days = {};
  completedTasks.forEach(function(t) {
    var d = new Date(t.completedAt);
    days[d.toDateString()] = true;
  });

  var streak = 0;
  var cursor = new Date();
  while (days[cursor.toDateString()]) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function calculatePeakHour(completedTasks) {
  if (completedTasks.length === 0) return "—";

  var hourCounts = {};
  completedTasks.forEach(function(t) {
    var hour = new Date(t.completedAt).getHours();
    hourCounts[hour] = (hourCounts[hour] || 0) + 1;
  });

  var peakHour = Object.keys(hourCounts).reduce(function(a, b) {
    return hourCounts[a] >= hourCounts[b] ? a : b;
  });

  var hourNum = parseInt(peakHour, 10);
  var label = hourNum === 0 ? "12 AM" : hourNum < 12 ? hourNum + " AM" : hourNum === 12 ? "12 PM" : (hourNum - 12) + " PM";
  return label;
}

function renderWeeklyChart(completedTasks) {
  var chart = document.getElementById("mmChart");
  chart.innerHTML = "";

  var dayLabels = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  var counts = [0, 0, 0, 0, 0, 0, 0];

  completedTasks.forEach(function(t) {
    var d = new Date(t.completedAt);
    var diffDays = Math.floor((new Date() - d) / (1000 * 60 * 60 * 24));
    if (diffDays >= 0 && diffDays < 7) {
      counts[d.getDay()]++;
    }
  });

  var max = Math.max.apply(null, counts.concat([1]));

  dayLabels.forEach(function(label, i) {
    var col = document.createElement("div");
    col.className = "mm-bar-col";

    var bar = document.createElement("div");
    bar.className = "mm-bar";
    bar.style.height = Math.max((counts[i] / max) * 100, 4) + "%";

    var lbl = document.createElement("span");
    lbl.className = "mm-bar-label";
    lbl.textContent = label;

    col.appendChild(bar);
    col.appendChild(lbl);
    chart.appendChild(col);
  });
}

function buildInsight(completedTasks, score) {
  if (completedTasks.length === 0) {
    return "Complete a few tasks to unlock your insight.";
  }

  var peak = calculatePeakHour(completedTasks);
  var streak = calculateStreak(completedTasks);

  if (score >= 70) {
    return "Strong work — you're finishing " + score + "% of your plan steps, usually around " + peak + ". Keep the streak going!";
  } else if (streak >= 2) {
    return "You're most productive around " + peak + ", and you've kept a " + streak + "-day streak. Nice consistency!";
  } else {
    return "You tend to get things done around " + peak + ". Try tackling your next task during that window.";
  }
}

/* ===================================================== */
/* ADDED: TASK DNA — AI subtask breakdown, time, difficulty, order */
/* ===================================================== */

function renderTaskDNAFromJSON(tasks){

    tasks.forEach(function(task, index){

        var card=document.createElement("div");

        card.className="dna-card";

        card.innerHTML="<h4>🧬 "+task.task+"</h4>";

        task.subtasks.forEach(function(sub){

            card.innerHTML+=`
            <div class="dna-subtask">
                <span>${sub.order}. ${sub.text}</span>
                <span>${sub.minutes} min</span>
                <span>${sub.difficulty}</span>
            </div>
            `;

        });

       var slots = document.querySelectorAll(".dna-slot");

if (slots[index]) {
    slots[index].innerHTML = "";
    slots[index].appendChild(card);
}

    });

}