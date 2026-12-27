# 🚀 Application Launcher & Daily Startup Guide

This guide outlines the specific, ordered steps required to launch and operate the full local application stack (Ollama AI Engine, Backend Proxy, and Frontend Renderer). **Follow this sequence exactly.**

## 🔲 Pre-Flight Checklist (One-Time Setup)

Before the first run, ensure you have the following installed:
1.  **Node.js:** Required to run the Backend Proxy.
2.  **Ollama:** The core AI service running on your machine.
3.  **Project Dependencies:** Navigate to the `backend` folder and run `npm install express axios` (or `yarn add express axios`) to install the required libraries for the proxy server.

## 🏁 Daily Startup Sequence

Execute these steps in order to ensure all services are running and ready to communicate.

### **STEP 1: Start the Core AI Engine (Ollama)**
Open your first terminal/command prompt and start the Ollama server. This must be running before any other component.
```bash
ollama serve
```
*Wait for the service to confirm it is running.*

### **STEP 2: Download and Verify the Model**
In a second terminal/command prompt, pull the specific GGUF model you want to use.
```bash
ollama pull [your_gguf_model_name]
```
*Wait for the model download to complete.*

### **STEP 3: Start the Backend Proxy (Communication Layer)**
Open a third terminal/command prompt and start the local API proxy. This acts as the translator between the UI and Ollama.
```bash
cd E:\Projects\lily-desktop\backend
node server.js
```
*Wait for the output: `🤖 Chat Backend Proxy listening at http://localhost:3001`*

### **STEP 4: Launch Lily**
Double-click `Lily.lnk` in `E:\Projects\lily-desktop` (or run `npm start` there).
Lily appears on the desktop together with her floating chat panel.
Drag the chat panel by its header to move it anywhere on the desktop, and drag its edges to resize it. Its position and size are remembered between launches. If the chat panel gets lost, right-click Lily (or use the tray icon) and choose **Reset Chat Position** / **Show Chat**.

---
**System Status:** All services (Ollama, Backend Proxy, Frontend) are running and should be communicating. You can now interact with the chat interface.





🟢 Step-by-Step Diagnostic Plan
Please follow these steps precisely. You will need three separate windows/terminals.

Terminal 1: The AI Engine (Ollama)
Task: Keep this terminal running. It holds the brain.
Command: ollama serve
Terminal 2: The Backend Proxy (Your Server)
Task: Keep this terminal running. This is the bridge.
Command: cd E:\Projects\lily-desktop\backend
Command: node server.js
Wait until you see the message: 🤖 Chat Backend Proxy listening at http://localhost:3001
Terminal 3: The Network Diagnostic (The Test)
Task: This terminal is for checking the connection without the browser.
Command: (Make sure this is the only window you are using)
Invoke-WebRequest -Uri http://localhost:3001/api/chat -Method POST -ContentType "application/json" -Body '{"message":"test"}'
Tell me exactly what happens in Terminal 3 after you run the Invoke-WebRequest command.

If you get a JSON response (even an error JSON): The server is running and accepting traffic! The problem is in the browser/frontend code.
If you get a timeout or connection refused error: The backend is not accessible, even if the server log said it was running. There might be a firewall or a port conflict.






You have identified two separate but related problems. I can confirm your suspicion on both counts:

1. Port Conflict (The bind Error)
Error: listen tcp 127.0.0.1:11434: bind: Only one usage of each socket address...

YES. This is 100% a port conflict.

What it means: Only one program can "listen" for incoming requests on a specific address and port at any given time.
The cause: If another program (like OpenCode, another local script, or a previous instance of Ollama) is already running and holding port 11434, the new ollama serve command cannot start.
2. API Endpoint Error (The 404 Error)
[BACKEND] Error communicating with Ollama: Request failed with status code 404

This happens after you successfully started the proxy (server.js). This 404 means the proxy is successfully talking to something at port 11434, but that server is responding: "I don't know what /api/generate you are talking about."

The most likely causes are:

Missing Model Name (High Probability): In E:\Projects\lily-desktop\backend\server.js, the line model: 'your_gguf_model_name' is a placeholder. If you didn't replace it with the exact name of a GGUF model you pulled via the Ollama client, Ollama will reject the request with a 404 or 400 error.
Model Not Pulled: Even if you entered a model name, if you haven't run ollama pull [model_name], Ollama doesn't have it, and it will fail the request.
🛠️ Action Plan (The Fix)
Follow these steps to resolve both issues and get the chat working:

1. Resolve Port 11434 Conflict (Must be done first):

STOP any running instances of Ollama or any other program you suspect is using port 11434.
Rerun ollama serve in its own dedicated terminal to ensure it starts cleanly.
2. Configure the Backend Proxy (Fixing the 404):

Open E:\Projects\lily-desktop\backend\server.js.
Find this line: model: 'your_gguf_model_name',
Replace 'your_gguf_model_name' with the exact name of the model you pulled via the Ollama client (e.g., 'llama3:8b').
3. Rerun the Backend:

Stop and restart node server.js in your third terminal.
When you run the Invoke-WebRequest test again, it should now succeed, connecting your proxy to the running model.
Try those three steps and report back the result of the Invoke-WebRequest test.


working 

to do get this to work
1. open temrinal and type ollama serve
2. open another temrinal cmd prompt and navigate to cd E:\Projects\lily-desktop\backend
and then type "node server.js" and hit enter
3. in the cd E:\Projects\lily-desktop\ directory open a file called "index_chat_test"
