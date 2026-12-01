# app.py
import gradio as gr
import subprocess
import time
import os
import requests
import json
import sys

# ─── 1. Start the Node.js Scanner in Background ───────────────
def start_scanner():
    """Launches the Node.js server in the background."""
    # Check if node is installed
    try:
        subprocess.run(["node", "--version"], check=True)
    except FileNotFoundError:
        print("Node.js not found, trying to install...")
        subprocess.run(["sudo", "apt-get", "update"], check=True)
        subprocess.run(["sudo", "apt-get", "install", "-y", "nodejs"], check=True)
    
    # Start the server in the background
    # We use Popen so it doesn't block the Gradio app
    subprocess.Popen([
        "node", "server.js"
    ], cwd=os.path.dirname(os.path.abspath(__file__)))

# Start the scanner when the app loads
start_scanner()

# ─── 2. Gradio Interface (UI) ─────────────────────────────────
def get_targets():
    try:
        # Query the local Node.js server (running on port 7861)
        res = requests.get("http://localhost:7861/targets", timeout=5)
        data = res.json()
        return json.dumps(data, indent=2)
    except Exception as e:
        return f"Error: {e}"

def get_health():
    try:
        res = requests.get("http://localhost:7861/health", timeout=5)
        data = res.json()
        return f"Status: {data['status']} | Active Servers: {data['servers']}"
    except Exception as e:
        return f"Error: {e}"

# Create a simple UI
with gr.Blocks() as demo:
    gr.Markdown("# 🥚 EggHunter Pro - Static Hub")
    gr.Markdown("Your Swarm Scanner is running in the background.")
    
    with gr.Row():
        with gr.Column():
            health_btn = gr.Button("Check Health")
            health_output = gr.Textbox(label="Health Status", interactive=False)
            
            targets_btn = gr.Button("Fetch Top Targets")
            targets_output = gr.Textbox(label="Top Targets (JSON)", interactive=False, lines=10)
        
        health_btn.click(get_health, outputs=health_output)
        targets_btn.click(get_targets, outputs=targets_output)

# Launch the Gradio app
if __name__ == "__main__":
    # server_name="0.0.0.0" makes it accessible from outside
    # server_port=7860 is the default Hugging Face port
    demo.launch(server_name="0.0.0.0", server_port=7860)