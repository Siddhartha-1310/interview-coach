import { useEffect, useRef, useState } from 'react';
import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision';

export const useFaceMonitor = ({ videoRef, enabled, onViolation }) => {
  const [monitorStatus, setMonitorStatus] = useState("ok"); // "ok" | "warning" | "paused"
  const [faceCount, setFaceCount] = useState(1);
  const [streamReady, setStreamReady] = useState(false);
  const [permissionError, setPermissionError] = useState(null);

  const detectorRef = useRef(null);
  const rafId = useRef(null);
  const lastViolationTime = useRef(0);
  
  // Track consecutive frames for sustained violations (approx 30fps)
  const noFaceFrames = useRef(0);
  const offCenterFrames = useRef(0);
  const THRESHOLD_FRAMES = 90; // ~3 seconds at 30fps
  const COOLDOWN_MS = 3000;

  useEffect(() => {
    let active = true;

    const initMonitor = async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 } });
        if (!active) {
          stream.getTracks().forEach(t => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play();
          setStreamReady(true);
        }

        const vision = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm"
        );
        
        if (!active) return;

        const detector = await FaceDetector.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
            delegate: "GPU"
          },
          runningMode: "VIDEO"
        });

        detectorRef.current = detector;
        if (enabled && active) {
          detectLoop();
        }

      } catch (err) {
        console.error("Camera access denied or failed:", err);
        if (active) setPermissionError(err.message || "Permission denied");
      }
    };

    const detectLoop = async () => {
      if (!videoRef.current || !detectorRef.current || !enabled || !active) return;
      
      const video = videoRef.current;
      if (video.readyState >= 2) {
        const startTimeMs = performance.now();
        const results = detectorRef.current.detectForVideo(video, startTimeMs);
        
        const count = results.detections.length;
        setFaceCount(count);

        const now = Date.now();
        const canTrigger = (now - lastViolationTime.current) > COOLDOWN_MS;

        if (count === 0) {
          noFaceFrames.current += 1;
          offCenterFrames.current = 0;
          if (noFaceFrames.current > THRESHOLD_FRAMES && canTrigger) {
            triggerViolation("no_face", "No face detected for over 3 seconds.");
            noFaceFrames.current = 0;
          }
        } else if (count > 1) {
          noFaceFrames.current = 0;
          offCenterFrames.current = 0;
          if (canTrigger) {
            triggerViolation("multiple_faces", "Multiple faces detected in frame.");
          }
        } else if (count === 1) {
          noFaceFrames.current = 0;
          
          // Check bounding box center
          const box = results.detections[0].boundingBox;
          // Normalized coordinates approx (if available, otherwise raw px / width)
          const centerX = (box.originX + box.width / 2) / video.videoWidth;
          
          if (centerX < 0.2 || centerX > 0.8) {
            offCenterFrames.current += 1;
            if (offCenterFrames.current > THRESHOLD_FRAMES && canTrigger) {
              triggerViolation("off_center", "Please stay in the center of the frame.");
              offCenterFrames.current = 0;
            }
          } else {
            offCenterFrames.current = 0;
            if (monitorStatus !== "paused") {
              setMonitorStatus("ok");
            }
          }
        }
      }
      
      if (active && enabled) {
        rafId.current = requestAnimationFrame(detectLoop);
      }
    };

    const triggerViolation = (type, note) => {
      lastViolationTime.current = Date.now();
      setMonitorStatus("paused");
      if (onViolation) onViolation(type, note);
    };

    initMonitor();

    return () => {
      active = false;
      if (rafId.current) cancelAnimationFrame(rafId.current);
      if (videoRef.current && videoRef.current.srcObject) {
        videoRef.current.srcObject.getTracks().forEach(t => t.stop());
      }
      if (detectorRef.current) detectorRef.current.close();
    };
  }, [enabled]); // Re-init not usually needed unless completely destroyed, but kept simple

  const stopMonitoring = () => {
    if (rafId.current) cancelAnimationFrame(rafId.current);
    if (videoRef.current && videoRef.current.srcObject) {
      videoRef.current.srcObject.getTracks().forEach(t => t.stop());
    }
  };

  return { monitorStatus, setMonitorStatus, faceCount, streamReady, permissionError, stopMonitoring };
};
