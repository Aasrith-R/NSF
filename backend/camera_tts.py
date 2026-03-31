from fastapi import FastAPI, File, UploadFile
from ultralytics import YOLO
import numpy as np
import cv2
import io
import asyncio
import httpx
import os
from dotenv import load_dotenv
from fastapi.middleware.cors import CORSMiddleware

load_dotenv()  # loads .env file into environment variables

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")

app = FastAPI()

# Add CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # In production, specify your frontend URL
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

yolo_model = YOLO("yolov8n.pt")

def get_direction(bbox, width):
    x1, _, x2, _ = bbox
    mid = (x1 + x2) / 2
    ratio = mid / width
    if ratio < 0.2:
        return "far left"
    elif ratio < 0.4:
        return "slightly left"
    elif ratio > 0.8:
        return "far right"
    elif ratio > 0.6:
        return "slightly right"
    return "directly ahead"

def estimate_distance_from_bbox(bbox, frame_height):
    x1, y1, x2, y2 = bbox
    box_height = y2 - y1
    relative_height = box_height / frame_height
    distance = max(0.2, 3 * (1 - relative_height))
    return round(distance, 2)

def distance_to_steps(meters):
    """Convert meters to approximate walking steps (avg step ~0.75m)."""
    return max(1, round(meters / 0.75))

def distance_to_feet(meters):
    """Convert meters to feet."""
    return round(meters * 3.28, 1)

async def query_gemini(detected_objects):
    prompt = (
        "You are a real-time navigation assistant for a blind person. "
        "Your job is to give short, actionable MOVEMENT INSTRUCTIONS — not just object labels.\n\n"
        "RULES:\n"
        "- Lead with the safest action: where to move, which direction to turn, or whether to stop.\n"
        "- Use intuitive units: steps (1 step ≈ 2.5 feet) and clock directions when helpful.\n"
        "- Mention obstacles only in terms of how to AVOID them.\n"
        "- If the path ahead is clear, say so with the clear distance.\n"
        "- For approaching people, indicate their direction of movement.\n"
        "- Be concise: 1–2 sentences max. Speak as if guiding someone in real time.\n\n"
        "GOOD examples:\n"
        '- "Move slightly right, path clear for 6 feet."\n'
        '- "Stop. Chair directly ahead, 2 steps away. Step left to go around."\n'
        '- "Door on your left, reachable in 3 steps."\n'
        '- "Person approaching from your right."\n'
        '- "Path is clear ahead for about 10 feet."\n\n'
        "BAD examples (do NOT say these):\n"
        '- "Chair ahead" (just a label, no action)\n'
        '- "I see a person and a table" (description, not navigation)\n\n'
        "Detected objects:\n"
    )
    for obj in detected_objects:
        steps = distance_to_steps(obj['distance'])
        feet = distance_to_feet(obj['distance'])
        prompt += (
            f"- {obj['label']}: {obj['direction']}, ~{feet} ft away (~{steps} steps), "
            f"risk: {obj['risk']}\n"
        )

    if not detected_objects:
        prompt += "- No objects detected.\n"
    prompt += "\nGive a navigation instruction now:"
    
    if not GEMINI_API_KEY:
        return "API key not configured. Please set GEMINI_API_KEY in your .env file."
    
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"gemini-2.5-flash:generateContent?key={GEMINI_API_KEY}"
    )
    json_data = {
        "contents": [
            {"parts": [{"text": prompt}]}
        ]
    }
    async with httpx.AsyncClient() as client:
        response = await client.post(url, json=json_data)
        if response.status_code != 200:
            error_detail = response.text
            print(f"Gemini API error: {response.status_code} - {error_detail}")
            # Return a fallback message instead of crashing
            return f"Warning: {len(detected_objects)} object(s) detected nearby. Please proceed with caution."
        data = response.json()
        return data["candidates"][0]["content"]["parts"][0]["text"]

async def query_gemini_navigate(detected_objects, nav_direction, nav_distance_ft):
    """Navigation-aware Gemini prompt: knows where the user is headed and prioritizes obstacle avoidance."""
    has_obstacles = any(o['risk'] in ('danger', 'caution') for o in detected_objects)

    prompt = (
        "You are a real-time navigation assistant guiding a blind person along a saved walking route.\n"
        f"They are currently heading: {nav_direction}, with {nav_distance_ft} feet remaining to the next waypoint.\n\n"
    )

    if has_obstacles:
        prompt += (
            "OBSTACLES DETECTED in their path. Your #1 priority is to help them AVOID these obstacles "
            "while staying as close to their intended route as possible.\n\n"
            "RULES:\n"
            "- If an obstacle is directly ahead or in the path, tell them to STOP first, then give avoidance direction.\n"
            "- After the avoidance move, tell them how to get BACK on their route.\n"
            "- Use steps and feet. Be concise: 2 sentences max.\n\n"
            "GOOD examples:\n"
            '- "Stop. Large obstacle ahead, 2 steps away. Step 3 steps to your left, then continue forward."\n'
            '- "Caution, object on your right. Stay left and keep going straight for 15 feet."\n'
            '- "Person ahead blocking your path. Pause, then move right to pass them."\n\n'
        )
    else:
        prompt += (
            "The path ahead appears CLEAR of obstacles.\n\n"
            "RULES:\n"
            "- Confirm the path is clear and reinforce the GPS direction.\n"
            "- Be concise: 1 sentence.\n\n"
            "GOOD examples:\n"
            '- "Path clear. Continue straight ahead for 30 feet."\n'
            '- "No obstacles. Keep heading slightly right, 20 feet to go."\n\n'
        )

    prompt += "Detected objects:\n"
    for obj in detected_objects:
        steps = distance_to_steps(obj['distance'])
        feet = distance_to_feet(obj['distance'])
        prompt += (
            f"- {obj['label']}: {obj['direction']}, ~{feet} ft away (~{steps} steps), "
            f"risk: {obj['risk']}\n"
        )
    if not detected_objects:
        prompt += "- No objects detected.\n"
    prompt += "\nGive a navigation instruction now:"

    if not GEMINI_API_KEY:
        return "API key not configured. Please set GEMINI_API_KEY in your .env file."

    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"gemini-2.5-flash:generateContent?key={GEMINI_API_KEY}"
    )
    json_data = {
        "contents": [
            {"parts": [{"text": prompt}]}
        ]
    }
    async with httpx.AsyncClient() as client:
        response = await client.post(url, json=json_data)
        if response.status_code != 200:
            error_detail = response.text
            print(f"Gemini API error: {response.status_code} - {error_detail}")
            if has_obstacles:
                return f"Warning: obstacle detected nearby. Stop and proceed with caution."
            return f"Path appears clear. Continue {nav_direction}."
        data = response.json()
        return data["candidates"][0]["content"]["parts"][0]["text"]


@app.post("/detect/")
async def detect(file: UploadFile = File(...)):
    # Read image bytes
    contents = await file.read()
    np_arr = np.frombuffer(contents, np.uint8)
    frame = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
    h, w, _ = frame.shape

    results = yolo_model(frame, verbose=False)[0]
    objects = []
    for box in results.boxes:
        cls = int(box.cls[0])
        label = yolo_model.names[cls]
        conf = float(box.conf[0])

        x1, y1, x2, y2 = box.xyxy[0].cpu().numpy()
        x1, y1, x2, y2 = int(x1), int(y1), int(x2), int(y2)

        distance = estimate_distance_from_bbox((x1, y1, x2, y2), h)
        direction = get_direction((x1, y1, x2, y2), w)

        if distance < 0.7:
            risk = "danger"
        elif distance < 1.5:
            risk = "caution"
        else:
            risk = "clear"

        objects.append({
            "label": label,
            "confidence": conf,
            "distance": distance,
            "direction": direction,
            "risk": risk,
            "bbox": (x1, y1, x2, y2)
        })

    # Query Gemini for a summary
    alert_text = await query_gemini(objects)

    return {
        "objects": objects,
        "alert_text": alert_text
    }

@app.post("/detect-navigate/")
async def detect_navigate(
    file: UploadFile = File(...),
    nav_direction: str = "straight ahead",
    nav_distance_ft: float = 0,
):
    """Detection endpoint for active navigation — obstacle-aware with GPS context."""
    contents = await file.read()
    np_arr = np.frombuffer(contents, np.uint8)
    frame = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)
    h, w, _ = frame.shape

    results = yolo_model(frame, verbose=False)[0]
    objects = []
    for box in results.boxes:
        cls = int(box.cls[0])
        label = yolo_model.names[cls]
        conf = float(box.conf[0])

        x1, y1, x2, y2 = box.xyxy[0].cpu().numpy()
        x1, y1, x2, y2 = int(x1), int(y1), int(x2), int(y2)

        distance = estimate_distance_from_bbox((x1, y1, x2, y2), h)
        direction = get_direction((x1, y1, x2, y2), w)

        if distance < 0.7:
            risk = "danger"
        elif distance < 1.5:
            risk = "caution"
        else:
            risk = "clear"

        objects.append({
            "label": label,
            "confidence": conf,
            "distance": distance,
            "direction": direction,
            "risk": risk,
            "bbox": (x1, y1, x2, y2)
        })

    has_obstacle = any(o['risk'] in ('danger', 'caution') for o in objects)

    alert_text = await query_gemini_navigate(objects, nav_direction, nav_distance_ft)

    return {
        "objects": objects,
        "alert_text": alert_text,
        "has_obstacle": has_obstacle,
        "obstacle_detected": has_obstacle,
    }


@app.post("/process-audio/")
async def process_audio_endpoint(file: UploadFile = File(...)):
    """Process audio for speaker separation and spatial captioning"""
    try:
        from audio_processing import process_audio
        return await process_audio(file)
    except ImportError as e:
        return {
            "error": f"Audio processing module not available: {str(e)}",
            "speakers": []
        }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8001)
