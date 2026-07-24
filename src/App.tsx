/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Sparkles, 
  Layers, 
  Upload, 
  Download, 
  Scissors, 
  Trash2, 
  ChevronRight, 
  Eye, 
  EyeOff, 
  Maximize2,
  Image as ImageIcon,
  RotateCcw,
  Sliders,
  Play,
  Pause,
  RefreshCw,
  Info,
  Layers3,
  Check,
  Video,
  Mic,
  MicOff,
  Compass,
  Package,
  HelpCircle,
  Settings
} from 'lucide-react';
import JSZip from 'jszip';

interface Layer {
  id: string;
  name: string;
  isVisible: boolean;
  imageUrl: string; // Transparent cropped base64
  bbox: number[]; // [ymin, xmin, ymax, xmax] in 0-1000 scale
  threshold: number; // Transparent background threshold key
  rigGroup?: 'head' | 'face_detail' | 'eye_l' | 'eye_r' | 'hair_front' | 'hair_middle' | 'hair_back' | 'body' | 'ignore';
}

const guessRigGroup = (name: string): 'head' | 'face_detail' | 'eye_l' | 'eye_r' | 'hair_front' | 'hair_middle' | 'hair_back' | 'body' | 'ignore' => {
  const n = name.toLowerCase();
  if (n.includes('eye_l') || n.includes('eyel') || (n.includes('eye') && n.includes('left'))) return 'eye_l';
  if (n.includes('eye_r') || n.includes('eyer') || (n.includes('eye') && n.includes('right'))) return 'eye_r';
  if (n.includes('mouth') || n.includes('nose') || n.includes('lip') || n.includes('tongue') || n.includes('brow') || n.includes('eyebrow')) return 'face_detail';
  if (n.includes('hair_front') || n.includes('front_hair') || n.includes('bangs')) return 'hair_front';
  if (n.includes('hair_middle') || n.includes('middle_hair') || n.includes('side_hair') || n.includes('side_l') || n.includes('side_r')) return 'hair_middle';
  if (n.includes('hair_back') || n.includes('back_hair') || n.includes('hair') || n.includes('tails')) return 'hair_back';
  if (n.includes('head') || n.includes('face') || n.includes('ear') || n.includes('cheek')) return 'head';
  if (n.includes('body') || n.includes('neck') || n.includes('torso') || n.includes('arm') || n.includes('hand') || n.includes('leg') || n.includes('cloth') || n.includes('bust') || n.includes('shoulder')) return 'body';
  return 'body';
};

export default function App() {
  const [baseImage, setBaseImage] = useState<string | null>(null);
  const [layers, setLayers] = useState<Layer[]>([]);
  const [imageAspectRatio, setImageAspectRatio] = useState<number>(3 / 4);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [showGenModal, setShowGenModal] = useState(false);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  
  // Tab/Navigation control
  const [activeTab, setActiveTab] = useState<'slicing' | 'rigging' | 'vtuber'>('slicing');
  
  // Custom manual slice drawing
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawStart, setDrawStart] = useState<{ x: number; y: number } | null>(null);
  const [drawCurrent, setDrawCurrent] = useState<{ x: number; y: number } | null>(null);

  // Live Rigging Simulator Sliders
  const [rigBlinkL, setRigBlinkL] = useState(1.0); // 0 to 1
  const [rigBlinkR, setRigBlinkR] = useState(1.0); // 0 to 1
  const [rigHeadYaw, setRigHeadYaw] = useState(0); // -20 to 20 deg
  const [rigHeadRoll, setRigHeadRoll] = useState(0); // -15 to 15 deg
  const [rigHairWind, setRigHairWind] = useState(0); // -10 to 10 deg
  const [rigMouthOpen, setRigMouthOpen] = useState(0.2); // 0 to 1
  const [isAutoAnimating, setIsAutoAnimating] = useState(false);
  const [animTime, setAnimTime] = useState(0);

  // Advanced Tracking options
  const [isCursorFollowing, setIsCursorFollowing] = useState(false);
  const [isMicActive, setIsMicActive] = useState(false);
  const [micVolume, setMicVolume] = useState(0);
  const [isWebcamActive, setIsWebcamActive] = useState(false);
  const [isMicSimulated, setIsMicSimulated] = useState(false);
  const [isWebcamSimulated, setIsWebcamSimulated] = useState(false);

  // VTuber Studio Packing options
  const [characterName, setCharacterName] = useState("VTube_Model_A");
  const [atlasResolution, setAtlasResolution] = useState<1024 | 2048>(2048);
  const [atlasMargin, setAtlasMargin] = useState<number>(12);
  const [compiledAtlasUrl, setCompiledAtlasUrl] = useState<string | null>(null);
  const [compiledCoords, setCompiledCoords] = useState<any>({});
  const [isCompilingAtlas, setIsCompilingAtlas] = useState(false);

  // Model API Configuration state
  const [provider, setProvider] = useState<'gemini' | 'openai'>(() => {
    return (localStorage.getItem('vtuber_api_provider') as 'gemini' | 'openai') || 'gemini';
  });
  const [geminiKey, setGeminiKey] = useState(() => {
    return localStorage.getItem('vtuber_gemini_key') || '';
  });
  const [openaiKey, setOpenaiKey] = useState(() => {
    return localStorage.getItem('vtuber_openai_key') || '';
  });
  const [geminiModel, setGeminiModel] = useState(() => {
    return localStorage.getItem('vtuber_gemini_model') || 'gemini-2.5-flash';
  });
  const [openaiModel, setOpenaiModel] = useState(() => {
    return localStorage.getItem('vtuber_openai_model') || 'gpt-4o-mini';
  });
  const [showConfigModal, setShowConfigModal] = useState(false);

  // Refs for tracking and uploads
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageContainerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackingCanvasRef = useRef<HTMLCanvasElement>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);

  // Derived current rig values
  const currentBlinkL = isAutoAnimating ? (Math.sin(animTime * 1.8) > 0.88 ? 0.1 : 1.0) : rigBlinkL;
  const currentBlinkR = isAutoAnimating ? (Math.sin(animTime * 1.8) > 0.88 ? 0.1 : 1.0) : rigBlinkR;
  const currentHeadYaw = isAutoAnimating ? (Math.sin(animTime * 0.8) * 14) : rigHeadYaw;
  const currentHeadRoll = isAutoAnimating ? (Math.cos(animTime * 0.6) * 8) : rigHeadRoll;
  const currentHairWind = isAutoAnimating ? (Math.sin(animTime * 1.3) * 7) : rigHairWind;
  const currentMouthOpen = isMicActive 
    ? micVolume 
    : (isAutoAnimating ? (0.25 + Math.sin(animTime * 2.5) * 0.35) : rigMouthOpen);

  const [genPrompt, setGenPrompt] = useState("");

  const SAMPLE_PROMPTS = [
    "Cyberpunk girl with neon highlights, futuristic visor, tech-wear jacket",
    "Fantasy elven princess, ornate crystal diadem, emerald flowing hair",
    "Gothic lolita witch, oversized ribbon hat, purple dress, mystical gaze",
    "Steampunk airship pilot, sleek goggles, leather collar jacket, golden hair"
  ];

  // Auto animation loop
  useEffect(() => {
    let frameId: number;
    if (isAutoAnimating || isMicActive || isWebcamActive) {
      const update = () => {
        setAnimTime((prev) => {
          const nextTime = prev + 0.05;
          // If microphone is active in simulation mode, modulate volume smoothly
          if (isMicActive && isMicSimulated) {
            setMicVolume(Math.max(0, 0.15 + Math.sin(nextTime * 4.0) * 0.35));
          }
          return nextTime;
        });
        frameId = requestAnimationFrame(update);
      };
      frameId = requestAnimationFrame(update);
    }
    return () => cancelAnimationFrame(frameId);
  }, [isAutoAnimating, isMicActive, isWebcamActive, isMicSimulated]);

  // Webcam eye blink/nodes animation simulation
  useEffect(() => {
    let timer: any;
    if (isWebcamActive && trackingCanvasRef.current) {
      const canvas = trackingCanvasRef.current;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const renderHUD = () => {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          
          // Draw a tech green target overlay
          ctx.strokeStyle = '#10B981';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 4]);
          
          // Outer circle
          ctx.beginPath();
          ctx.arc(canvas.width / 2, canvas.height / 2, 70, 0, Math.PI * 2);
          ctx.stroke();

          // Face mapping nodes
          ctx.setLineDash([]);
          ctx.fillStyle = '#10B981';
          const points = [
            { x: 120, y: 90 }, { x: 180, y: 90 }, // Eyes
            { x: 150, y: 120 },                  // Nose
            { x: 130, y: 150 }, { x: 170, y: 150 }, { x: 150, y: 160 }, // Mouth
            { x: 90, y: 110 }, { x: 210, y: 110 }, // Ears/Sides
            { x: 150, y: 70 },                   // Forehead
            { x: 150, y: 190 }                    // Chin
          ];

          // Add simple movement mapping to nodes
          const offsetX = currentHeadYaw * 1.5;
          const offsetY = currentHeadRoll * 1.0;

          points.forEach((pt, idx) => {
            let px = pt.x + offsetX;
            let py = pt.y + offsetY;
            
            // Eye blink mapping
            if (idx === 0) py += (1 - currentBlinkL) * 3;
            if (idx === 1) py += (1 - currentBlinkR) * 3;
            // Mouth mapping
            if (idx === 5) py += currentMouthOpen * 6;

            ctx.beginPath();
            ctx.arc(px, py, 3, 0, Math.PI * 2);
            ctx.fill();

            // Draw line to nose (center anchor)
            if (idx !== 2) {
              ctx.strokeStyle = 'rgba(16, 185, 129, 0.2)';
              ctx.beginPath();
              ctx.moveTo(points[2].x + offsetX, points[2].y + offsetY);
              ctx.lineTo(px, py);
              ctx.stroke();
            }
          });

          // Text overlay
          ctx.fillStyle = '#10B981';
          ctx.font = 'bold 9px monospace';
          ctx.fillText("NODE TRACK: LIVE", 15, 20);
          ctx.fillText(`YAW: ${currentHeadYaw.toFixed(1)}°`, 15, 32);
          ctx.fillText(`MOUTH: ${Math.round(currentMouthOpen * 100)}%`, 15, 44);

          timer = requestAnimationFrame(renderHUD);
        };
        renderHUD();
      }
    }
    return () => cancelAnimationFrame(timer);
  }, [isWebcamActive, currentHeadYaw, currentHeadRoll, currentBlinkL, currentBlinkR, currentMouthOpen]);

  // Handle aspect ratio
  useEffect(() => {
    if (baseImage) {
      const img = new Image();
      img.src = baseImage;
      img.onload = () => {
        if (img.naturalHeight > 0) {
          setImageAspectRatio(img.naturalWidth / img.naturalHeight);
        }
      };
    }
  }, [baseImage]);

  // Handle microphone input for dynamic speech lip-sync
  const toggleMicInput = async () => {
    if (isMicActive) {
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach(track => track.stop());
        micStreamRef.current = null;
      }
      if (audioContextRef.current) {
        audioContextRef.current.close();
        audioContextRef.current = null;
      }
      setIsMicActive(false);
      setIsMicSimulated(false);
      setMicVolume(0);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      audioContextRef.current = audioContext;
      analyserRef.current = analyser;
      micStreamRef.current = stream;

      const bufferLength = analyser.frequencyBinCount;
      const dataArray = new Uint8Array(bufferLength);
      
      setIsMicActive(true);
      setIsMicSimulated(false);
      setIsAutoAnimating(false);

      const updateVolume = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const avg = sum / dataArray.length;
        // Map average volume amplitude to mouth scale Y
        const vol = Math.min(1.0, avg / 45);
        setMicVolume(vol);
        if (audioContextRef.current && audioContextRef.current.state !== 'closed') {
          requestAnimationFrame(updateVolume);
        }
      };
      requestAnimationFrame(updateVolume);
    } catch (err: any) {
      console.warn("Microphone access failed - initiating Voice Simulation Mode:", err.message || err);
      setIsMicActive(true);
      setIsMicSimulated(true);
      setIsAutoAnimating(true);
    }
  };

  // Handle webcam tracking stream
  const toggleWebcam = async () => {
    if (isWebcamActive) {
      if (webcamStreamRef.current) {
        webcamStreamRef.current.getTracks().forEach(track => track.stop());
        webcamStreamRef.current = null;
      }
      setIsWebcamActive(false);
      setIsWebcamSimulated(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play();
      }
      webcamStreamRef.current = stream;
      setIsWebcamActive(true);
      setIsWebcamSimulated(false);
      setIsAutoAnimating(true); // Run auto motion to simulate webcam head tilts
    } catch (err: any) {
      console.warn("Webcam access failed - initiating Camera Simulation Mode:", err.message || err);
      setIsWebcamActive(true);
      setIsWebcamSimulated(true);
      setIsAutoAnimating(true);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        setBaseImage(event.target?.result as string);
        setLayers([]);
        setSelectedLayerId(null);
        setCompiledAtlasUrl(null);
      };
      reader.readAsDataURL(file);
    }
  };

  // Generate cropped part with antialiased transparent thresholding
  const generatePartCrop = (imgUrl: string, bbox: number[], threshold: number): Promise<string> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.src = imgUrl;
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(imgUrl);
          return;
        }

        const width = img.naturalWidth;
        const height = img.naturalHeight;

        // Convert normalized bounding box to pixel coordinates
        const x = Math.max(0, Math.floor((bbox[1] / 1000) * width));
        const y = Math.max(0, Math.floor((bbox[0] / 1000) * height));
        const w = Math.min(width - x, Math.ceil(((bbox[3] - bbox[1]) / 1000) * width));
        const h = Math.min(height - y, Math.ceil(((bbox[2] - bbox[0]) / 1000) * height));

        if (w <= 0 || h <= 0) {
          resolve(imgUrl);
          return;
        }

        canvas.width = w;
        canvas.height = h;
        ctx.drawImage(img, x, y, w, h, 0, 0, w, h);

        const imgData = ctx.getImageData(0, 0, w, h);
        const data = imgData.data;

        // Smooth antialiased boundary transparency
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const lightness = (r + g + b) / 3;
          
          if (lightness > threshold) {
            data[i + 3] = 0; // Translucent
          } else if (lightness > (threshold - 15)) {
            // Anti-aliasing gradient fade
            const factor = (threshold - lightness) / 15;
            data[i + 3] = Math.floor(data[i + 3] * factor);
          }
        }

        ctx.putImageData(imgData, 0, 0);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => resolve(imgUrl);
    });
  };

  const triggerRecrop = async (layerId: string, updatedBbox: number[], updatedThreshold: number) => {
    if (!baseImage) return;
    const croppedUrl = await generatePartCrop(baseImage, updatedBbox, updatedThreshold);
    setLayers(prev => prev.map(l => l.id === layerId ? { ...l, bbox: updatedBbox, threshold: updatedThreshold, imageUrl: croppedUrl } : l));
  };

  const analyzeLayers = async () => {
    if (!baseImage) return;
    setIsAnalyzing(true);
    try {
      const res = await fetch('/api/analyze-layers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          image: baseImage,
          customProvider: provider,
          customApiKey: provider === 'openai' ? openaiKey : geminiKey,
          customModel: provider === 'openai' ? openaiModel : geminiModel
        })
      });
      
      if (!res.ok) {
        let errorMsg = "Please try again.";
        try {
          const errData = await res.json();
          errorMsg = errData.message || errData.error || errorMsg;
        } catch {
          try {
            const text = await res.text();
            if (text && text.length < 200) {
              errorMsg = text;
            } else {
              errorMsg = `Server returned status code ${res.status}`;
            }
          } catch {
            errorMsg = `Server returned status code ${res.status}`;
          }
        }
        alert("AI Slicing Layer Analysis failed: " + errorMsg);
        return;
      }
      
      const data = await res.json();
      
      if (data.parts) {
        const rawLayers: Layer[] = [];
        for (let i = 0; i < data.parts.length; i++) {
          const part = data.parts[i];
          const threshold = 242;
          const croppedUrl = await generatePartCrop(baseImage, part.bbox, threshold);
          rawLayers.push({
            id: `layer-${Date.now()}-${i}`,
            name: part.name,
            isVisible: true,
            imageUrl: croppedUrl,
            bbox: part.bbox,
            threshold,
            rigGroup: guessRigGroup(part.name)
          });
        }
        setLayers(rawLayers);
        setCompiledAtlasUrl(null); // Reset packed atlas
      }
    } catch (err) {
      console.error(err);
      alert("AI analysis layer detection failed. Please make sure your server is online and try again.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const createCustomLayer = async (bbox: number[]) => {
    if (!baseImage) return;
    const defaultName = `part_${layers.length + 1}`;
    const defaultThreshold = 242;
    const croppedUrl = await generatePartCrop(baseImage, bbox, defaultThreshold);
    
    const newL: Layer = {
      id: `layer-${Date.now()}-${layers.length}`,
      name: defaultName,
      isVisible: true,
      imageUrl: croppedUrl,
      bbox,
      threshold: defaultThreshold,
      rigGroup: guessRigGroup(defaultName)
    };
    setLayers(prev => [...prev, newL]);
    setSelectedLayerId(newL.id);
    setCompiledAtlasUrl(null); // Reset atlas
  };

  // Cursor head follow calculations
  const handleMouseMoveFollow = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isCursorFollowing || activeTab !== 'rigging') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Normalize coordinates (-1 to 1)
    const relX = ((x / rect.width) * 2) - 1;
    const relY = ((y / rect.height) * 2) - 1;

    setRigHeadYaw(relX * 22);
    setRigHeadRoll(relY * 14);
    setRigHairWind(-relX * 8);
  };

  const handleMouseLeaveFollow = () => {
    if (isCursorFollowing) {
      setRigHeadYaw(0);
      setRigHeadRoll(0);
      setRigHairWind(0);
    }
  };

  // 2D Bin Packing for high-performance Texture Atlas Compilation
  const packLayersOnAtlas = (layersToPack: Layer[], size: number, padding: number) => {
    const sorted = [...layersToPack].map(l => {
      const h = Math.round((l.bbox[2] - l.bbox[0]) * 10);
      const w = Math.round((l.bbox[3] - l.bbox[1]) * 10);
      return { layer: l, w, h };
    }).sort((a, b) => b.h - a.h); // Sort height descending for maximal row fit

    const packed: any = {};
    let currentX = padding;
    let currentY = padding;
    let rowHeight = 0;

    for (const item of sorted) {
      if (currentX + item.w + padding > size) {
        currentX = padding;
        currentY += rowHeight + padding;
        rowHeight = 0;
      }

      packed[item.layer.id] = {
        name: item.layer.name,
        x: currentX,
        y: currentY,
        w: item.w,
        h: item.h,
        layer: item.layer
      };

      rowHeight = Math.max(rowHeight, item.h);
      currentX += item.w + padding;
    }

    return packed;
  };

  const runCompileAtlas = async (): Promise<{ atlasUrl: string; coordinates: any }> => {
    setIsCompilingAtlas(true);
    return new Promise((resolve) => {
      setTimeout(() => {
        const canvas = document.createElement('canvas');
        canvas.width = atlasResolution;
        canvas.height = atlasResolution;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setIsCompilingAtlas(false);
          resolve({ atlasUrl: '', coordinates: {} });
          return;
        }

        ctx.clearRect(0, 0, atlasResolution, atlasResolution);

        const packing = packLayersOnAtlas(layers, atlasResolution, atlasMargin);
        const ids = Object.keys(packing);

        if (ids.length === 0) {
          setIsCompilingAtlas(false);
          resolve({ atlasUrl: '', coordinates: {} });
          return;
        }

        const coordinates: any = {};
        let loadedCount = 0;

        ids.forEach(id => {
          const item = packing[id];
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.src = item.layer.imageUrl;
          img.onload = () => {
            ctx.drawImage(img, item.x, item.y, item.w, item.h);
            coordinates[item.name] = {
              x: item.x,
              y: item.y,
              width: item.w,
              height: item.h,
              originalBbox: item.layer.bbox
            };
            loadedCount++;
            if (loadedCount === ids.length) {
              const resUrl = canvas.toDataURL('image/png');
              setCompiledAtlasUrl(resUrl);
              setCompiledCoords(coordinates);
              setIsCompilingAtlas(false);
              resolve({ atlasUrl: resUrl, coordinates });
            }
          };
          img.onerror = () => {
            loadedCount++;
            if (loadedCount === ids.length) {
              const resUrl = canvas.toDataURL('image/png');
              setCompiledAtlasUrl(resUrl);
              setCompiledCoords(coordinates);
              setIsCompilingAtlas(false);
              resolve({ atlasUrl: resUrl, coordinates });
            }
          };
        });
      }, 600);
    });
  };

  // Compile full VTuber Studio compatible package (.ZIP) with built-in offline preview
  const downloadVTuberPack = async () => {
    if (layers.length === 0) return;
    
    let atlasResult = { atlasUrl: compiledAtlasUrl || '', coordinates: compiledCoords };
    if (!compiledAtlasUrl) {
      atlasResult = await runCompileAtlas();
    }

    if (!atlasResult.atlasUrl) {
      alert("Failed to compile the unified texture atlas sheet.");
      return;
    }

    const zip = new JSZip();
    const cleanName = characterName.replace(/\s+/g, "_");

    // Add unified compiled Texture Atlas PNG
    const atlasBase64 = atlasResult.atlasUrl.split(',')[1];
    zip.file(`textures/texture_00.png`, atlasBase64, { base64: true });

    // Add individual sliced transparent layers
    layers.forEach((layer) => {
      const base64Data = layer.imageUrl.split(',')[1];
      zip.file(`layers/${layer.name}.png`, base64Data, { base64: true });
    });

    // Create a ready-to-run interactive offline web simulator
    const offlineHtml = generateOfflineHtml(layers, atlasResult.coordinates, cleanName);
    zip.file(`VTuber_Offline_Play_Simulator.html`, offlineHtml);

    // Create standard VTube Studio model3.json config
    const model3Json = {
      "Version": 3,
      "FileReferences": {
        "Moc": `${cleanName}.moc3`,
        "Textures": [
          `textures/texture_00.png`
        ],
        "Physics": `${cleanName}.physics3.json`,
        "DisplayInfo": `${cleanName}.cdi3.json`
      },
      "Groups": [
        {
          "Target": "Parameter",
          "Name": "LipSync",
          "Ids": ["ParamMouthOpenY"]
        },
        {
          "Target": "Parameter",
          "Name": "EyeBlink",
          "Ids": ["ParamEyeLOpen", "ParamEyeROpen"]
        }
      ],
      "Parameters": [
        { "Id": "ParamAngleX", "GroupId": "Head", "Min": -30.0, "Max": 30.0, "Default": 0.0 },
        { "Id": "ParamAngleY", "GroupId": "Head", "Min": -30.0, "Max": 30.0, "Default": 0.0 },
        { "Id": "ParamAngleZ", "GroupId": "Head", "Min": -30.0, "Max": 30.0, "Default": 0.0 },
        { "Id": "ParamEyeLOpen", "GroupId": "Eye", "Min": 0.0, "Max": 1.0, "Default": 1.0 },
        { "Id": "ParamEyeROpen", "GroupId": "Eye", "Min": 0.0, "Max": 1.0, "Default": 1.0 },
        { "Id": "ParamMouthOpenY", "GroupId": "Mouth", "Min": 0.0, "Max": 1.0, "Default": 0.0 }
      ]
    };
    zip.file(`${cleanName}.model3.json`, JSON.stringify(model3Json, null, 2));

    // Create structural coordinates placement layout mapping manifest
    const manifest = {
      generator: "Live2D AutoCutter Workstation",
      characterName: characterName,
      timestamp: new Date().toISOString(),
      atlasSize: `${atlasResolution}x${atlasResolution}`,
      layers: layers.map(l => ({
        name: l.name,
        rigGroup: l.rigGroup,
        originalBbox: l.bbox,
        atlasCoords: atlasResult.coordinates[l.name] || null
      }))
    };
    zip.file(`layer_positions_manifest.json`, JSON.stringify(manifest, null, 2));

    // Create clear instructions guide
    const readme = `=======================================================
VTube STUDIO RIG READY EXPORT PACKAGE
Character Name: ${characterName}
Generated On: ${new Date().toLocaleString()}
=======================================================

WHAT'S IN THIS PACKAGE:
1. textures/texture_00.png:
   Your compiled ${atlasResolution}x${atlasResolution} high-res Texture Atlas.
   All character components are arranged cleanly with precise padding.

2. layers/:
   Transparent isolated PNG files for each character layer.

3. ${cleanName}.model3.json:
   Descriptor file for VTube Studio / Live2D Cubism.

4. layer_positions_manifest.json:
   Coordinate positioning manifest detailing original coordinates on the atlas.

5. VTuber_Offline_Play_Simulator.html:
   Offline browser-run game player! Double-click this file to load your character 
   with fully active cursor-tracking and mouth speaking animations immediately!

HOW TO RIG IN CUBISM EDITOR:
-------------------------------------------------------
1. Start a new model project in Live2D Cubism.
2. Load "textures/texture_00.png" as the primary texture atlas.
3. Import the coordinates from "layer_positions_manifest.json" to place elements 
   onto the mesh canvas instantly, preserving proportions!

IMPORTING TO VTuber STUDIO:
-------------------------------------------------------
VTube Studio requires a compiled binary .moc3 file. Compile your model in Cubism Editor 
using this texture pack, then copy this directory inside VTube Studio's "Live2DModels" folder.
`;
    zip.file(`readme_vtuber_studio.txt`, readme);

    const blob = await zip.generateAsync({ type: "blob" });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${cleanName}_VTubeStudio_Pack.zip`;
    link.click();
  };

  const generateOfflineHtml = (layersToPack: Layer[], coords: any, cleanName: string): string => {
    const list = layersToPack.map(l => {
      const coord = coords[l.name];
      if (!coord) return null;
      return {
        name: l.name,
        rigGroup: l.rigGroup || 'body',
        top: l.bbox[0] / 10,
        left: l.bbox[1] / 10,
        hScale: (l.bbox[2] - l.bbox[0]) / 10,
        wScale: (l.bbox[3] - l.bbox[1]) / 10,
        src: `layers/${l.name}.png`
      };
    }).filter(Boolean);

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${cleanName} - Offline Live Rig Player</title>
  <style>
    body {
      margin: 0;
      background: #0B0F19;
      color: #f8fafc;
      font-family: system-ui, sans-serif;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      overflow: hidden;
    }
    #viewport {
      position: relative;
      width: 480px;
      height: 640px;
      background: #111827;
      border: 3px solid #10b981;
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.8);
    }
    .part {
      position: absolute;
      transform-origin: center center;
      pointer-events: none;
      transition: transform 0.08s ease-out;
    }
    #hud {
      position: absolute;
      top: 15px;
      left: 15px;
      background: rgba(15, 23, 42, 0.9);
      border: 1px solid #10b981;
      padding: 8px 12px;
      font-family: monospace;
      font-size: 10px;
      border-radius: 4px;
      z-index: 10;
    }
    h2 { margin: 0 0 10px 0; color: #10b981; font-size: 18px; text-transform: uppercase; }
  </style>
</head>
<body>
  <h2>${cleanName} - Interactive Player</h2>
  <p style="margin: 0 0 15px 0; opacity: 0.6; font-size: 12px;">Move mouse over viewport to rotate head & sway hair</p>
  
  <div id="viewport">
    <div id="hud">
      <div style="color: #10b981; font-weight: bold; margin-bottom: 3px;">SYSTEM ONLINE</div>
      <div>YAW: <span id="val-yaw">0.0</span>°</div>
      <div>ROLL: <span id="val-roll">0.0</span>°</div>
    </div>
    
    ${list.map(layer => `
    <img 
      id="img-${layer?.name}"
      src="${layer?.src}" 
      class="part" 
      data-group="${layer?.rigGroup}"
      style="top: ${layer?.top}%; left: ${layer?.left}%; width: ${layer?.wScale}%; height: ${layer?.hScale}%;"
    />`).join('')}
  </div>

  <script>
    const viewport = document.getElementById('viewport');
    const imgs = Array.from(document.querySelectorAll('.part'));
    const yawEl = document.getElementById('val-yaw');
    const rollEl = document.getElementById('val-roll');
    
    let anim = 0;
    let blink = 1.0;

    // Auto-blink
    setInterval(() => {
      if (Math.random() > 0.8) {
        blink = 0.1;
        setTimeout(() => { blink = 1.0; }, 100);
      }
    }, 1600);

    viewport.addEventListener('mousemove', (e) => {
      const rect = viewport.getBoundingClientRect();
      const relX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const relY = ((e.clientY - rect.top) / rect.height) * 2 - 1;

      const yaw = relX * 22;
      const roll = relY * 12;

      yawEl.innerText = yaw.toFixed(1);
      rollEl.innerText = roll.toFixed(1);

      anim += 0.06;
      const sway = Math.sin(anim) * 3;

      imgs.forEach(img => {
        const group = img.getAttribute('data-group');
        let t = '';

        if (group === 'hair_back') {
          t = \`rotate(\${sway * 1.5}deg) translateX(\${yaw * 0.12}px)\`;
        } else if (group === 'body') {
          t = \`translateY(\${Math.sin(anim * 1.1) * 1.5}px)\`;
        } else if (group === 'head' || group === 'face_detail' || group === 'eye_l' || group === 'eye_r' || group === 'hair_front' || group === 'hair_middle') {
          let px = 0;
          let r = roll;
          
          if (group === 'head') px = yaw * 0.45;
          else if (group === 'eye_l' || group === 'eye_r') {
            px = yaw * 0.58;
            t = \`scaleY(\${blink}) \`;
          } else if (group === 'face_detail') {
            px = yaw * 0.65;
            if (img.id.includes('mouth') || img.id.includes('lip')) {
              t = \`scaleY(\${0.7 + Math.sin(anim * 3) * 0.35}px) \`;
            }
          } else if (group === 'hair_front') {
            px = yaw * 0.52;
            r = roll + (sway * 1.6);
          } else if (group === 'hair_middle') {
            px = yaw * 0.48;
            r = roll + (sway * 1.1);
          }
          t += \`translateX(\${px}px) translateY(\${Math.abs(yaw) * 0.04}px) rotate(\${r}deg)\`;
        }
        img.style.transform = t;
      });
    });

    viewport.addEventListener('mouseleave', () => {
      imgs.forEach(img => { img.style.transform = ''; });
      yawEl.innerText = '0.0';
      rollEl.innerText = '0.0';
    });
  </script>
</body>
</html>`;
  };

  const generateCharacter = async (prompt: string) => {
    setIsGenerating(true);
    setShowGenModal(false);
    try {
      const res = await fetch('/api/generate-character', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          prompt,
          customProvider: provider,
          customApiKey: provider === 'openai' ? openaiKey : geminiKey,
          customModel: provider === 'openai' ? openaiModel : geminiModel
        })
      });
      const data = await res.json();
      
      if (res.status === 402) {
        alert("Image generation requires a billing-ready Gemini API plan. Please connect a valid developer key in settings.");
        return;
      }

      if (data.imageUrl) {
        setBaseImage(data.imageUrl);
        setLayers([]);
        setSelectedLayerId(null);
        setCompiledAtlasUrl(null);
      } else if (data.error) {
        alert("Generation Error: " + (data.message || data.error));
      }
    } catch (err) {
      console.error(err);
      alert("Generation failed due to a server connection timeout.");
    } finally {
      setIsGenerating(false);
    }
  };

  // Manual cropping handlers
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (activeTab !== 'slicing' || !baseImage || isAnalyzing) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setIsDrawing(true);
    setDrawStart({ x, y });
    setDrawCurrent({ x, y });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDrawing || !drawStart) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
    const y = Math.max(0, Math.min(e.clientY - rect.top, rect.height));
    setDrawCurrent({ x, y });
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDrawing || !drawStart || !drawCurrent) return;
    setIsDrawing(false);

    const rect = e.currentTarget.getBoundingClientRect();
    const x1 = Math.min(drawStart.x, drawCurrent.x);
    const y1 = Math.min(drawStart.y, drawCurrent.y);
    const x2 = Math.max(drawStart.x, drawCurrent.x);
    const y2 = Math.max(drawStart.y, drawCurrent.y);

    const width = rect.width;
    const height = rect.height;

    if ((x2 - x1) > 12 && (y2 - y1) > 12) {
      const ymin = Math.round((y1 / height) * 1000);
      const xmin = Math.round((x1 / width) * 1000);
      const ymax = Math.round((y2 / height) * 1000);
      const xmax = Math.round((x2 / width) * 1000);

      createCustomLayer([ymin, xmin, ymax, xmax]);
    }

    setDrawStart(null);
    setDrawCurrent(null);
  };

  const handleCoordinateSliderChange = (index: number, val: number) => {
    if (!selectedLayerId) return;
    const layer = layers.find(l => l.id === selectedLayerId);
    if (!layer) return;

    const nextBbox = [...layer.bbox];
    nextBbox[index] = val;

    if (index === 0 && nextBbox[0] >= nextBbox[2]) nextBbox[0] = nextBbox[2] - 5;
    if (index === 1 && nextBbox[1] >= nextBbox[3]) nextBbox[1] = nextBbox[3] - 5;
    if (index === 2 && nextBbox[2] <= nextBbox[0]) nextBbox[2] = nextBbox[0] + 5;
    if (index === 3 && nextBbox[3] <= nextBbox[1]) nextBbox[3] = nextBbox[1] + 5;

    triggerRecrop(selectedLayerId, nextBbox, layer.threshold);
  };

  const selectedLayer = layers.find(l => l.id === selectedLayerId);

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-[#F4F3EF] text-[#222222] font-sans">
      
      {/* Neo-brutalist Header Bar */}
      <header className="h-16 border-b-2 border-black bg-white flex items-center justify-between px-6 z-20 shadow-[0_2px_0px_0px_rgba(0,0,0,1)]">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-[#10B981] border-2 border-black flex items-center justify-center shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
            <Layers className="w-5 h-5 text-black" />
          </div>
          <div>
            <h1 className="font-mono font-black text-lg tracking-tight uppercase leading-none">
              VTube <span className="bg-black text-[#10B981] px-1.5 py-0.5 rounded">AutoRig</span>
            </h1>
            <span className="text-[9px] font-mono font-bold uppercase tracking-widest opacity-60">AI Port-to-Layer Slicing Suite</span>
          </div>
        </div>
        
        {/* Core Tab Switcher */}
        {baseImage && (
          <div className="flex bg-[#EAE8E3] p-1 border-2 border-black font-mono text-xs shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
            <button 
              onClick={() => setActiveTab('slicing')}
              className={`px-4 py-1.5 flex items-center gap-2 font-black uppercase transition-all ${activeTab === 'slicing' ? 'bg-white border border-black text-black shadow-[1px_1px_0px_0px_rgba(0,0,0,1)]' : 'opacity-60 hover:opacity-100'}`}
              id="tab-slicing"
            >
              <Scissors className="w-3.5 h-3.5 text-[#10B981]" />
              1. Slicing Studio
            </button>
            <button 
              onClick={() => setActiveTab('rigging')}
              className={`px-4 py-1.5 flex items-center gap-2 font-black uppercase transition-all ${activeTab === 'rigging' ? 'bg-white border border-black text-black shadow-[1px_1px_0px_0px_rgba(0,0,0,1)]' : 'opacity-60 hover:opacity-100'}`}
              id="tab-rigging"
            >
              <Sliders className="w-3.5 h-3.5 text-[#10B981]" />
              2. Live Rig Simulator
            </button>
            <button 
              onClick={() => setActiveTab('vtuber')}
              className={`px-4 py-1.5 flex items-center gap-2 font-black uppercase transition-all ${activeTab === 'vtuber' ? 'bg-white border border-black text-black shadow-[1px_1px_0px_0px_rgba(0,0,0,1)]' : 'opacity-60 hover:opacity-100'}`}
              id="tab-vtuber"
            >
              <Package className="w-3.5 h-3.5 text-[#10B981]" />
              3. VTuber Studio Packer
            </button>
          </div>
        )}

        <div className="flex items-center gap-3">
          <button 
            onClick={() => {
              setGenPrompt(SAMPLE_PROMPTS[Math.floor(Math.random() * SAMPLE_PROMPTS.length)]);
              setShowGenModal(true);
            }}
            className="px-3.5 py-1.5 font-mono text-xs font-black uppercase bg-[#FBBF24] hover:bg-[#F59E0B] border-2 border-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] transition-all flex items-center gap-1.5"
            id="btn-character-forge"
          >
            <Sparkles className="w-3.5 h-3.5 animate-bounce" />
            AI Generator
          </button>

          <button 
            onClick={() => setShowConfigModal(true)}
            className="px-3.5 py-1.5 font-mono text-xs font-black uppercase bg-[#D1FAE5] hover:bg-[#A7F3D0] border-2 border-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] transition-all flex items-center gap-1.5"
            id="btn-api-config"
          >
            <Settings className="w-3.5 h-3.5" />
            API Keys
          </button>
          
          <button 
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-1.5 font-mono text-xs font-black uppercase bg-white hover:bg-neutral-100 border-2 border-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] transition-all flex items-center gap-1.5"
            id="btn-upload"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload
          </button>
          <input 
            type="file" 
            ref={fileInputRef} 
            className="hidden" 
            accept="image/*" 
            onChange={handleFileUpload} 
          />
        </div>
      </header>

      {/* Main Container */}
      <div className="flex-1 flex overflow-hidden">
        
        {/* Left Control Sidebar */}
        <aside className="w-64 border-r-2 border-black bg-white flex flex-col p-4 justify-between z-10 shadow-[2px_0px_0px_0px_rgba(0,0,0,0.05)]">
          <div className="space-y-5 overflow-y-auto pr-1">
            
            {/* Context Sensitive Helper Info */}
            <div className="p-3 bg-[#FEF3C7] border-2 border-black font-mono text-[11px] leading-relaxed shadow-[3px_3px_0px_0px_rgba(0,0,0,1)]">
              <div className="flex items-center gap-1.5 font-black text-black text-xs mb-1.5">
                <Info className="w-3.5 h-3.5 text-blue-600" />
                {activeTab === 'slicing' && "SLICING STUDIO"}
                {activeTab === 'rigging' && "LIVE RIG STUDIO"}
                {activeTab === 'vtuber' && "VTUBER PACKER"}
              </div>
              {activeTab === 'slicing' && (
                <div className="space-y-1">
                  <p>• Run <strong className="text-[#10B981]">Auto-Separate</strong> to segment the sheet into key parts instantly.</p>
                  <p>• Or <strong className="font-bold">click & drag</strong> directly on the portrait to extract unique parts.</p>
                </div>
              )}
              {activeTab === 'rigging' && (
                <div className="space-y-1">
                  <p>• Moving the sliders tilts/sways the respective parts on the visual rig.</p>
                  <p>• Enable <strong className="text-[#10B981]">Cursor Track</strong> to turn the head organically.</p>
                  <p>• Enable <strong className="text-[#10B981]">LipSync</strong> to make the mouth react to your voice!</p>
                </div>
              )}
              {activeTab === 'vtuber' && (
                <div className="space-y-1">
                  <p>• Packs all sliced layers onto a unified square Texture Atlas automatically.</p>
                  <p>• Configures correct parameters mapped to VTube Studio formats.</p>
                  <p>• Downloads a complete rig pack with offline simulator.</p>
                </div>
              )}
            </div>

            {/* TAB 1: Slicing Studio Sidebar Tools */}
            {activeTab === 'slicing' && (
              <div className="space-y-4">
                <h4 className="text-xs font-mono font-black uppercase tracking-wide text-neutral-400">Manual Crops</h4>
                <div className="p-3 border-2 border-dashed border-neutral-300 bg-neutral-50 font-mono text-center text-xs">
                  <p className="font-bold mb-1 uppercase">Selection Active</p>
                  <p className="text-[10px] opacity-60">Draw boxes on the central canvas image to add custom ribbons, accessories, or limbs.</p>
                </div>
                
                {layers.length > 0 && (
                  <button 
                    onClick={() => {
                      if (confirm("Discard all compiled layers? This action cannot be undone.")) {
                        setLayers([]);
                        setSelectedLayerId(null);
                        setCompiledAtlasUrl(null);
                      }
                    }}
                    className="w-full flex items-center justify-center gap-1.5 py-2 font-mono text-xs font-black uppercase bg-red-100 hover:bg-red-200 text-red-600 border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] transition-all"
                    id="btn-clear-slices"
                  >
                    <Trash2 className="w-4 h-4" />
                    Reset Slices
                  </button>
                )}
              </div>
            )}

            {/* TAB 2: Live Rigging Sidebar Tools */}
            {activeTab === 'rigging' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-black pb-2">
                  <h4 className="text-xs font-mono font-black uppercase tracking-wide text-neutral-400">Calibration</h4>
                  <button 
                    onClick={() => setIsAutoAnimating(!isAutoAnimating)}
                    className={`px-2 py-0.5 border-2 border-black font-mono text-[10px] font-black uppercase flex items-center gap-1 shadow-[1.5px_1.5px_0px_0px_rgba(0,0,0,1)] ${isAutoAnimating ? 'bg-[#10B981]' : 'bg-white'}`}
                    id="btn-auto-animate"
                  >
                    {isAutoAnimating ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />}
                    {isAutoAnimating ? 'Pause' : 'Auto Motion'}
                  </button>
                </div>

                {/* Tracking Modality Toggles */}
                <div className="space-y-2 font-mono text-xs">
                  <button
                    onClick={() => setIsCursorFollowing(!isCursorFollowing)}
                    className={`w-full p-2.5 border-2 border-black text-left font-black flex items-center justify-between shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] ${isCursorFollowing ? 'bg-[#D1FAE5]' : 'bg-white'}`}
                    id="btn-cursor-track"
                  >
                    <span className="flex items-center gap-1.5">
                      <Compass className="w-4 h-4" />
                      Cursor Head-Turn
                    </span>
                    <span className="text-[9px] font-bold opacity-60">{isCursorFollowing ? 'ON' : 'OFF'}</span>
                  </button>

                  <button
                    onClick={toggleMicInput}
                    className={`w-full p-2.5 border-2 border-black text-left font-black flex items-center justify-between shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] ${isMicActive ? 'bg-[#D1FAE5]' : 'bg-white'}`}
                    id="btn-mic-lipsync"
                  >
                    <span className="flex items-center gap-1.5">
                      <Mic className="w-4 h-4" />
                      Voice Lip-Sync
                    </span>
                    <span className="text-[9px] font-bold opacity-60">{isMicActive ? 'ON' : 'OFF'}</span>
                  </button>

                  <button
                    onClick={toggleWebcam}
                    className={`w-full p-2.5 border-2 border-black text-left font-black flex items-center justify-between shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] ${isWebcamActive ? 'bg-[#D1FAE5]' : 'bg-white'}`}
                    id="btn-webcam-track"
                  >
                    <span className="flex items-center gap-1.5">
                      <Video className="w-4 h-4" />
                      Webcam Face PIP
                    </span>
                    <span className="text-[9px] font-bold opacity-60">{isWebcamActive ? 'ON' : 'OFF'}</span>
                  </button>
                </div>

                {/* Rigging Sliders */}
                <div className="space-y-3 font-mono text-[11px] pt-2 border-t border-black">
                  <span className="text-[10px] font-black text-neutral-400 block uppercase">Manual Rig Adjustments</span>
                  
                  <div className="bg-white border-2 border-black p-2 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
                    <div className="flex justify-between mb-1">
                      <span className="font-bold">Mouth Open</span>
                      <span className="font-bold bg-[#10B981] px-1 border border-black text-[10px]">{Math.round(currentMouthOpen * 100)}%</span>
                    </div>
                    <input 
                      type="range" min="0" max="1" step="0.05"
                      value={currentMouthOpen}
                      onChange={(e) => {
                        setRigMouthOpen(parseFloat(e.target.value));
                        setIsMicActive(false);
                      }}
                      className="w-full accent-black cursor-pointer"
                    />
                  </div>

                  <div className="bg-white border-2 border-black p-2 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
                    <div className="flex justify-between mb-1">
                      <span className="font-bold">Blink L / R</span>
                      <span className="font-bold bg-[#10B981] px-1 border border-black text-[10px]">{Math.round((currentBlinkL + currentBlinkR)/2 * 100)}%</span>
                    </div>
                    <input 
                      type="range" min="0" max="1" step="0.05"
                      value={currentBlinkL}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setRigBlinkL(val);
                        setRigBlinkR(val);
                        setIsAutoAnimating(false);
                      }}
                      className="w-full accent-black cursor-pointer"
                    />
                  </div>

                  <div className="bg-white border-2 border-black p-2 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
                    <div className="flex justify-between mb-1">
                      <span className="font-bold">Head Turn (Yaw)</span>
                      <span className="font-bold bg-[#10B981] px-1 border border-black text-[10px]">{currentHeadYaw.toFixed(1)}°</span>
                    </div>
                    <input 
                      type="range" min="-22" max="22" step="0.5"
                      value={currentHeadYaw}
                      onChange={(e) => {
                        setRigHeadYaw(parseFloat(e.target.value));
                        setIsCursorFollowing(false);
                        setIsAutoAnimating(false);
                      }}
                      className="w-full accent-black cursor-pointer"
                    />
                  </div>

                  <div className="bg-white border-2 border-black p-2 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]">
                    <div className="flex justify-between mb-1">
                      <span className="font-bold">Head Tilt (Roll)</span>
                      <span className="font-bold bg-[#10B981] px-1 border border-black text-[10px]">{currentHeadRoll.toFixed(1)}°</span>
                    </div>
                    <input 
                      type="range" min="-14" max="14" step="0.5"
                      value={currentHeadRoll}
                      onChange={(e) => {
                        setRigHeadRoll(parseFloat(e.target.value));
                        setIsCursorFollowing(false);
                        setIsAutoAnimating(false);
                      }}
                      className="w-full accent-black cursor-pointer"
                    />
                  </div>

                  <button 
                    onClick={() => {
                      setRigBlinkL(1.0);
                      setRigBlinkR(1.0);
                      setRigHeadYaw(0);
                      setRigHeadRoll(0);
                      setRigHairWind(0);
                      setRigMouthOpen(0.2);
                      setIsAutoAnimating(false);
                      setIsCursorFollowing(false);
                    }}
                    className="w-full py-1.5 border-2 border-black bg-white hover:bg-neutral-100 font-bold uppercase text-[10px] shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)]"
                  >
                    Reset Rig State
                  </button>
                </div>
              </div>
            )}

            {/* TAB 3: VTuber Studio Packer Sidebar Tools */}
            {activeTab === 'vtuber' && (
              <div className="space-y-4">
                <h4 className="text-xs font-mono font-black uppercase tracking-wide text-neutral-400">Atlas Settings</h4>
                
                <div className="space-y-3 font-mono text-[11px]">
                  <div>
                    <label className="font-bold block mb-1">CHARACTER NAME:</label>
                    <input 
                      type="text"
                      value={characterName}
                      onChange={(e) => setCharacterName(e.target.value)}
                      className="w-full border-2 border-black px-2 py-1.5 bg-white font-bold"
                    />
                  </div>

                  <div>
                    <label className="font-bold block mb-1">ATLAS WIDTH/HEIGHT:</label>
                    <select
                      value={atlasResolution}
                      onChange={(e) => {
                        setAtlasResolution(parseInt(e.target.value) as any);
                        setCompiledAtlasUrl(null); // Reset
                      }}
                      className="w-full border-2 border-black p-1.5 bg-white font-bold"
                    >
                      <option value="1024">1024 x 1024 px</option>
                      <option value="2048">2048 x 2048 px (Standard)</option>
                    </select>
                  </div>

                  <div>
                    <div className="flex justify-between font-bold mb-1">
                      <span>BORDER BLEED (MARGIN):</span>
                      <span>{atlasMargin}px</span>
                    </div>
                    <input 
                      type="range" min="4" max="32" step="2"
                      value={atlasMargin}
                      onChange={(e) => {
                        setAtlasMargin(parseInt(e.target.value));
                        setCompiledAtlasUrl(null); // Reset
                      }}
                      className="w-full accent-black cursor-pointer"
                    />
                  </div>

                  <button
                    onClick={runCompileAtlas}
                    disabled={isCompilingAtlas || layers.length === 0}
                    className={`w-full py-2.5 border-2 border-black text-xs font-black uppercase shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] transition-all flex items-center justify-center gap-1.5 ${isCompilingAtlas ? 'bg-neutral-200 cursor-wait' : 'bg-[#10B981] hover:bg-[#0ea5e9]'}`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isCompilingAtlas ? 'animate-spin' : ''}`} />
                    Compile Atlas Sheet
                  </button>
                </div>
              </div>
            )}

          </div>

          {/* Sidebar Footer Metrics */}
          <div className="border-t-2 border-black pt-4 font-mono text-[10px] space-y-1.5 opacity-60">
            <div>PROJECT: {characterName.toUpperCase()}</div>
            <div>COMPILATIONS: {layers.length} RIG-READY LAYERS</div>
            <div className="flex items-center gap-1">
              STATUS: 
              <span className="w-2 h-2 rounded-full bg-[#10B981] inline-block animate-pulse" />
              ONLINE
            </div>
          </div>
        </aside>

        {/* Center Main Stage Viewport */}
        <main className="flex-1 relative flex items-center justify-center p-6 overflow-auto bg-[#F4F3EF] bg-[radial-gradient(#c6c5be_1.5px,transparent_1.5px)] [background-size:24px_24px]">
          {baseImage ? (
            <div className="w-full h-full flex flex-col justify-between">
              
              {/* Upper Tab Context Header */}
              <div className="bg-white border-2 border-black p-3 mb-4 flex items-center justify-between shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] font-mono text-xs">
                <div className="flex items-center gap-2">
                  <span className="px-1.5 py-0.5 bg-black text-white font-bold rounded">
                    {activeTab === 'slicing' && 'STEP 1'}
                    {activeTab === 'rigging' && 'STEP 2'}
                    {activeTab === 'vtuber' && 'STEP 3'}
                  </span>
                  <span className="font-bold">
                    {activeTab === 'slicing' && 'PORTRAIT LAYER EXTRACOR WORKBENCH'}
                    {activeTab === 'rigging' && 'INTERACTIVE LIVE RIG CALIBRATION'}
                    {activeTab === 'vtuber' && 'VTube STUDIO COMPATIBLE RENDER ENGINE'}
                  </span>
                </div>
                <div className="text-[10px] font-bold opacity-60">
                  {layers.length} parts sliced
                </div>
              </div>

              {/* Viewport Core Box */}
              <div className="flex-1 flex items-center justify-center relative min-h-[420px]">
                
                {activeTab === 'slicing' && (
                  /* Layout Slicer Area */
                  <div 
                    ref={imageContainerRef}
                    onMouseDown={handleMouseDown}
                    onMouseMove={handleMouseMove}
                    onMouseUp={handleMouseUp}
                    className="relative group bg-white border-2 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] select-none overflow-hidden max-h-[72vh] cursor-crosshair flex items-center justify-center"
                  >
                    <img 
                      src={baseImage} 
                      alt="Portrait Layer Canvas" 
                      className={`max-h-[66vh] object-contain pointer-events-none transition-all duration-300 ${isAnalyzing ? 'opacity-30 blur-[2px]' : ''}`}
                      referrerPolicy="no-referrer"
                    />
                    
                    {/* Visualizing Layer bounding boxes on top of sheet */}
                    {layers.map((layer) => (
                      layer.isVisible && (
                        <div 
                          key={layer.id}
                          className={`absolute border-2 transition-all cursor-pointer ${selectedLayerId === layer.id ? 'border-[#10B981] bg-[#10B981]/25 ring-4 ring-black/15 z-15' : 'border-black/35 hover:border-black hover:bg-black/5'}`}
                          style={{
                            top: `${layer.bbox[0] / 10}%`,
                            left: `${layer.bbox[1] / 10}%`,
                            height: `${(layer.bbox[2] - layer.bbox[0]) / 10}%`,
                            width: `${(layer.bbox[3] - layer.bbox[1]) / 10}%`,
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedLayerId(layer.id);
                          }}
                        >
                          <span className="absolute top-0 left-0 bg-black text-white px-1.5 py-0.5 text-[8px] font-mono uppercase transform -translate-y-full border border-black pointer-events-none select-none font-bold">
                            {layer.name}
                          </span>
                        </div>
                      )
                    ))}

                    {/* Drag selection draw Box */}
                    {isDrawing && drawStart && drawCurrent && (
                      <div 
                        className="absolute border-2 border-dashed border-blue-600 bg-blue-500/20"
                        style={{
                          left: Math.min(drawStart.x, drawCurrent.x),
                          top: Math.min(drawStart.y, drawCurrent.y),
                          width: Math.abs(drawStart.x - drawCurrent.x),
                          height: Math.abs(drawStart.y - drawCurrent.y),
                        }}
                      />
                    )}

                    {/* Slicing Progress Banner overlay */}
                    {isAnalyzing && (
                      <div className="absolute inset-0 flex items-center justify-center bg-white/70 backdrop-blur-sm z-30">
                        <div className="bg-white border-2 border-black p-6 shadow-[5px_5px_0px_0px_rgba(0,0,0,1)] flex flex-col items-center gap-4">
                          <motion.div 
                            animate={{ rotate: 360 }}
                            transition={{ repeat: Infinity, duration: 1.0, ease: "linear" }}
                            className="w-12 h-12 border-4 border-black border-t-[#10B981] rounded-full" 
                          />
                          <div className="text-center">
                            <span className="font-mono text-sm font-black uppercase tracking-tight block">AI LAYER SEPARATION COMPILING</span>
                            <span className="text-[10px] font-mono opacity-50 block mt-1">High Vision Landmark Extraction</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'rigging' && (
                  /* Live Rigging Simulator Area */
                  (() => {
                    const headL = layers.find(l => (l.rigGroup === 'head' || l.name.toLowerCase() === 'head') && l.isVisible);
                    let pivotX = "50%";
                    let pivotY = "30%";
                    if (headL) {
                      const cy = (headL.bbox[0] + headL.bbox[2]) / 2;
                      const cx = (headL.bbox[1] + headL.bbox[3]) / 2;
                      pivotX = `${cx / 10}%`;
                      pivotY = `${cy / 10}%`;
                    }
                    
                    return (
                      <div 
                        onMouseMove={handleMouseMoveFollow}
                        onMouseLeave={handleMouseLeaveFollow}
                        className="relative bg-white border-2 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] flex items-center justify-center overflow-hidden max-h-[72vh]"
                        style={{
                          height: '520px',
                          width: `${520 * imageAspectRatio}px`,
                          aspectRatio: imageAspectRatio,
                        }}
                      >
                        {/* Layer stack compiling based on active rig controls */}
                        <div className="relative w-full h-full scale-[1.04]">
                          
                          {/* Back hairs (Rear wind sway) */}
                          {layers.filter(l => (l.rigGroup === 'hair_back') && l.isVisible).map(layer => {
                            const sway = currentHairWind * 1.35;
                            return (
                              <div 
                                key={layer.id}
                                className="absolute origin-top transition-transform duration-75 ease-out"
                                style={{
                                  top: `${layer.bbox[0] / 10}%`,
                                  left: `${layer.bbox[1] / 10}%`,
                                  height: `${(layer.bbox[2] - layer.bbox[0]) / 10}%`,
                                  width: `${(layer.bbox[3] - layer.bbox[1]) / 10}%`,
                                  transform: `rotate(${sway}deg) translateX(${currentHeadYaw * 0.12}px)`,
                                }}
                              >
                                <img src={layer.imageUrl} className="w-full h-full object-contain" />
                              </div>
                            );
                          })}

                          {/* Torso/Arms/Body layers */}
                          {layers.filter(l => (l.rigGroup === 'body' || !l.rigGroup) && l.id !== headL?.id && l.isVisible).map(layer => {
                            const breatheY = Math.sin(animTime * 1.5) * 1.6;
                            return (
                              <div 
                                key={layer.id}
                                className="absolute transition-transform duration-100 ease-out"
                                style={{
                                  top: `${layer.bbox[0] / 10}%`,
                                  left: `${layer.bbox[1] / 10}%`,
                                  height: `${(layer.bbox[2] - layer.bbox[0]) / 10}%`,
                                  width: `${(layer.bbox[3] - layer.bbox[1]) / 10}%`,
                                  transform: `translateY(${breatheY}px)`,
                                }}
                              >
                                <img src={layer.imageUrl} className="w-full h-full object-contain" />
                              </div>
                            );
                          })}

                          {/* Neck layer (Slight lag behind head) */}
                          {layers.filter(l => l.name.toLowerCase().includes('neck') && l.isVisible).map(layer => (
                            <div 
                              key={layer.id}
                              className="absolute transition-transform duration-100"
                              style={{
                                top: `${layer.bbox[0] / 10}%`,
                                left: `${layer.bbox[1] / 10}%`,
                                height: `${(layer.bbox[2] - layer.bbox[0]) / 10}%`,
                                width: `${(layer.bbox[3] - layer.bbox[1]) / 10}%`,
                                transform: `translateX(${currentHeadYaw * 0.15}px)`,
                              }}
                            >
                              <img src={layer.imageUrl} className="w-full h-full object-contain" />
                            </div>
                          ))}

                          {/* Anchor group of Head/Face elements (Rotating around face center) */}
                          <div 
                            className="absolute inset-0 transition-transform duration-100 ease-out"
                            style={{
                              transformOrigin: `${pivotX} ${pivotY}`,
                              transform: `translateX(${currentHeadYaw * 0.45}px) translateY(${Math.abs(currentHeadYaw) * 0.05}px) rotate(${currentHeadRoll}deg)`,
                            }}
                          >
                            {/* Head skin layer */}
                            {layers.filter(l => (l.rigGroup === 'head' || l.name.toLowerCase() === 'head') && l.id !== headL?.id && l.isVisible).map(layer => (
                              <div 
                                key={layer.id}
                                className="absolute"
                                style={{
                                  top: `${layer.bbox[0] / 10}%`,
                                  left: `${layer.bbox[1] / 10}%`,
                                  height: `${(layer.bbox[2] - layer.bbox[0]) / 10}%`,
                                  width: `${(layer.bbox[3] - layer.bbox[1]) / 10}%`,
                                }}
                              >
                                <img src={layer.imageUrl} className="w-full h-full object-contain" />
                              </div>
                            ))}
                            {headL && (
                              <div 
                                className="absolute"
                                style={{
                                  top: `${headL.bbox[0] / 10}%`,
                                  left: `${headL.bbox[1] / 10}%`,
                                  height: `${(headL.bbox[2] - headL.bbox[0]) / 10}%`,
                                  width: `${(headL.bbox[3] - headL.bbox[1]) / 10}%`,
                                }}
                              >
                                <img src={headL.imageUrl} className="w-full h-full object-contain" />
                              </div>
                            )}

                            {/* Left Eye with blink compression */}
                            {layers.filter(l => (l.rigGroup === 'eye_l') && l.isVisible).map(layer => (
                              <div 
                                key={layer.id}
                                className="absolute origin-center transition-transform duration-75"
                                style={{
                                  top: `${layer.bbox[0] / 10}%`,
                                  left: `${layer.bbox[1] / 10}%`,
                                  height: `${(layer.bbox[2] - layer.bbox[0]) / 10}%`,
                                  width: `${(layer.bbox[3] - layer.bbox[1]) / 10}%`,
                                  transform: `scaleY(${currentBlinkL}) translateX(${currentHeadYaw * 0.16}px)`,
                                }}
                              >
                                <img src={layer.imageUrl} className="w-full h-full object-contain" />
                              </div>
                            ))}

                            {/* Right Eye with blink compression */}
                            {layers.filter(l => (l.rigGroup === 'eye_r') && l.isVisible).map(layer => (
                              <div 
                                key={layer.id}
                                className="absolute origin-center transition-transform duration-75"
                                style={{
                                  top: `${layer.bbox[0] / 10}%`,
                                  left: `${layer.bbox[1] / 10}%`,
                                  height: `${(layer.bbox[2] - layer.bbox[0]) / 10}%`,
                                  width: `${(layer.bbox[3] - layer.bbox[1]) / 10}%`,
                                  transform: `scaleY(${currentBlinkR}) translateX(${currentHeadYaw * 0.16}px)`,
                                }}
                              >
                                <img src={layer.imageUrl} className="w-full h-full object-contain" />
                              </div>
                            ))}

                            {/* Face details (mouth, eyebrows, nose) with custom lipsync vocal scaling */}
                            {layers.filter(l => (l.rigGroup === 'face_detail' || l.name.toLowerCase().includes('nose')) && l.isVisible).map(layer => {
                              const isMouthElement = layer.name.toLowerCase().includes('mouth') || layer.name.toLowerCase().includes('lip');
                              return (
                                <div 
                                  key={layer.id}
                                  className="absolute origin-center transition-transform duration-100"
                                  style={{
                                    top: `${layer.bbox[0] / 10}%`,
                                    left: `${layer.bbox[1] / 10}%`,
                                    height: `${(layer.bbox[2] - layer.bbox[0]) / 10}%`,
                                    width: `${(layer.bbox[3] - layer.bbox[1]) / 10}%`,
                                    transform: `translateX(${currentHeadYaw * 0.24}px) ${isMouthElement ? `scaleY(${currentMouthOpen * 2.5 + 0.3})` : ''}`,
                                  }}
                                >
                                  <img src={layer.imageUrl} className="w-full h-full object-contain" />
                                </div>
                              );
                            })}

                            {/* Forehead front hair / bangs (sways with wind and pivots) */}
                            {layers.filter(l => (l.rigGroup === 'hair_front') && l.isVisible).map(layer => {
                              const hairSway = currentHairWind * 1.55;
                              return (
                                <div 
                                  key={layer.id}
                                  className="absolute origin-top transition-transform duration-100"
                                  style={{
                                    top: `${layer.bbox[0] / 10}%`,
                                    left: `${layer.bbox[1] / 10}%`,
                                    height: `${(layer.bbox[2] - layer.bbox[0]) / 10}%`,
                                    width: `${(layer.bbox[3] - layer.bbox[1]) / 10}%`,
                                    transform: `rotate(${hairSway}deg) translateX(${currentHeadYaw * 0.22}px)`,
                                  }}
                                >
                                  <img src={layer.imageUrl} className="w-full h-full object-contain" />
                                </div>
                              );
                            })}

                            {/* Middle side hair bangs (sways with wind) */}
                            {layers.filter(l => (l.rigGroup === 'hair_middle') && l.isVisible).map(layer => {
                              const hairSway = currentHairWind * 1.15;
                              return (
                                <div 
                                  key={layer.id}
                                  className="absolute origin-top transition-transform duration-100"
                                  style={{
                                    top: `${layer.bbox[0] / 10}%`,
                                    left: `${layer.bbox[1] / 10}%`,
                                    height: `${(layer.bbox[2] - layer.bbox[0]) / 10}%`,
                                    width: `${(layer.bbox[3] - layer.bbox[1]) / 10}%`,
                                    transform: `rotate(${hairSway}deg) translateX(${currentHeadYaw * 0.15}px)`,
                                  }}
                                >
                                  <img src={layer.imageUrl} className="w-full h-full object-contain" />
                                </div>
                              );
                            })}

                          </div>
                        </div>

                        {/* Webcam Interactive HUD overlay */}
                        {isWebcamActive && (
                          <div className="absolute bottom-3 right-3 w-32 h-24 border-2 border-[#10B981] bg-black rounded overflow-hidden shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] z-30">
                            {isWebcamSimulated ? (
                              <div className="w-full h-full flex flex-col items-center justify-center bg-zinc-900 relative">
                                {/* Color bar stripes for simulator */}
                                <div className="absolute inset-0 flex opacity-25">
                                  <div className="flex-1 bg-neutral-300" />
                                  <div className="flex-1 bg-yellow-300" />
                                  <div className="flex-1 bg-cyan-300" />
                                  <div className="flex-1 bg-green-300" />
                                  <div className="flex-1 bg-purple-300 animate-pulse" />
                                  <div className="flex-1 bg-red-300" />
                                  <div className="flex-1 bg-blue-300" />
                                </div>
                                <div className="z-10 text-[6.5px] text-[#10B981] font-black uppercase text-center tracking-wider bg-black/65 px-1 py-0.5 rounded border border-[#10B981]/30">
                                  CAM SIMULATED
                                </div>
                              </div>
                            ) : (
                              <video 
                                ref={videoRef} 
                                className="w-full h-full object-cover scale-x-[-1]" 
                                muted 
                                playsInline 
                              />
                            )}
                            <canvas 
                              ref={trackingCanvasRef} 
                              className="absolute inset-0 w-full h-full"
                              width={128}
                              height={96}
                            />
                            <div className="absolute top-1 left-1.5 flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-ping" />
                              <span className="font-mono text-[6.5px] text-white bg-black/60 px-1 py-0.2 rounded font-bold">
                                {isWebcamSimulated ? 'MOCK FEED' : 'PIP STREAM'}
                              </span>
                            </div>
                          </div>
                        )}

                        {/* HUD Metrics telemetry overlay */}
                        <div className="absolute top-3 left-3 flex flex-col gap-1 select-none pointer-events-none z-10 font-mono text-[8.5px] font-bold">
                          <div className="flex items-center gap-1.5 bg-black text-white px-2 py-0.5 border border-black">
                            <span className={`w-1.5 h-1.5 rounded-full ${isAutoAnimating ? 'bg-[#10B981] animate-ping' : 'bg-yellow-400'}`} />
                            {isAutoAnimating ? 'CALIBRATION ONLINE' : 'MANUAL INJECT'}
                          </div>
                          {isMicActive && (
                            <div className="bg-white border border-black px-1.5 py-0.5 text-[#10B981] flex items-center gap-1">
                              <Mic className="w-2.5 h-2.5" />
                              VOICE REACT: {Math.round(micVolume * 100)}%
                            </div>
                          )}
                          <div className="bg-white/95 border border-black px-1.5 py-0.5">
                            YAW: {currentHeadYaw.toFixed(1)}° • ROLL: {currentHeadRoll.toFixed(1)}°
                          </div>
                        </div>

                        <div className="absolute top-3 right-3 flex flex-col items-end gap-1 font-mono text-[8.5px] font-bold pointer-events-none z-10">
                          <div className="bg-white/95 border border-black px-1.5 py-0.5">
                            PIVOT_X: {pivotX} • PIVOT_Y: {pivotY}
                          </div>
                        </div>

                        <div className="absolute bottom-3 left-3 bg-[#10B981] border-2 border-black px-2 py-0.5 font-mono text-[9px] font-black z-10 shadow-[1px_1px_0px_0px_rgba(0,0,0,1)]">
                          LIVE2D RUNTIME ENGINE
                        </div>
                      </div>
                    );
                  })()
                )}

                {activeTab === 'vtuber' && (
                  /* VTuber Studio Packer Area */
                  <div className="w-full max-w-2xl bg-white border-2 border-black p-5 shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] font-mono">
                    <div className="grid grid-cols-2 gap-6">
                      
                      {/* Left: Atlas Layout Rendering */}
                      <div>
                        <h4 className="text-xs font-black uppercase mb-2 text-neutral-400">Packed Texture Atlas</h4>
                        <div className="w-full aspect-square border-2 border-black bg-neutral-100 flex flex-col items-center justify-center relative overflow-hidden [background-image:radial-gradient(#d1d5db_1.5px,transparent_1.5px)] [background-size:16px_16px] p-2">
                          {compiledAtlasUrl ? (
                            <div className="relative w-full h-full flex items-center justify-center">
                              <img 
                                src={compiledAtlasUrl} 
                                alt="Compiled Texture Atlas" 
                                className="max-w-full max-h-full object-contain border border-black/10 bg-white"
                              />
                              <div className="absolute bottom-1 right-1 bg-black text-white text-[8px] px-1 py-0.5 font-bold uppercase">
                                {atlasResolution}x{atlasResolution} PNG
                              </div>
                            </div>
                          ) : (
                            <div className="text-center p-6 text-neutral-400">
                              <Package className="w-12 h-12 mx-auto mb-3 opacity-30 animate-pulse" />
                              <p className="text-[10px] font-bold">UNCOMPILED ATLAS SHEET</p>
                              <p className="text-[9px] leading-tight mt-1 opacity-80">Click the "Compile Atlas Sheet" button on the sidebar to arrange transparent parts into a unified layout.</p>
                            </div>
                          )}

                          {isCompilingAtlas && (
                            <div className="absolute inset-0 bg-white/80 flex flex-col items-center justify-center gap-3">
                              <motion.div 
                                animate={{ rotate: 360 }}
                                transition={{ repeat: Infinity, duration: 0.8, ease: "linear" }}
                                className="w-10 h-10 border-4 border-black border-t-[#10B981] rounded-full"
                              />
                              <span className="text-[10px] font-bold text-black uppercase">PACKING 2D BOUNDS...</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Right: Package contents list & Export button */}
                      <div className="flex flex-col justify-between py-1">
                        <div className="space-y-4">
                          <div>
                            <h4 className="text-xs font-black uppercase mb-1.5 text-neutral-400">VTuber Package Bundle</h4>
                            <div className="p-3 bg-neutral-50 border border-black space-y-1.5 text-[10px]">
                              <div className="flex items-center gap-1 text-green-600 font-bold">
                                <Check className="w-3.5 h-3.5" />
                                <span>textures/texture_00.png ({atlasResolution}px)</span>
                              </div>
                              <div className="flex items-center gap-1 text-green-600 font-bold">
                                <Check className="w-3.5 h-3.5" />
                                <span>layers/ [All transparent parts folder]</span>
                              </div>
                              <div className="flex items-center gap-1 text-green-600 font-bold">
                                <Check className="w-3.5 h-3.5" />
                                <span>${characterName.replace(/\s+/g, "_")}.model3.json</span>
                              </div>
                              <div className="flex items-center gap-1 text-green-600 font-bold">
                                <Check className="w-3.5 h-3.5" />
                                <span>layer_positions_manifest.json</span>
                              </div>
                              <div className="flex items-center gap-1 text-amber-500 font-bold">
                                <Check className="w-3.5 h-3.5" />
                                <span>VTuber_Offline_Play_Simulator.html (Interactive)</span>
                              </div>
                            </div>
                          </div>

                          <div className="text-[10px] text-neutral-500 leading-normal">
                            <p className="font-bold text-neutral-700 uppercase mb-1">💡 ADVANCED INTEGRATION BENEFIT:</p>
                            Importing this generated package saves you 15+ hours of manual character cutting. The texture atlas and manifest map immediately into standard Cubism parameter rigs!
                          </div>
                        </div>

                        <button
                          onClick={downloadVTuberPack}
                          disabled={layers.length === 0}
                          className={`w-full py-3.5 border-2 border-black text-xs font-black uppercase shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] transition-all flex items-center justify-center gap-2 ${
                            layers.length === 0 
                              ? 'bg-neutral-200 text-neutral-400 border-neutral-300 cursor-not-allowed shadow-none' 
                              : 'bg-black text-white hover:bg-neutral-800'
                          }`}
                          id="btn-export-vtuber-pack"
                        >
                          <Download className="w-4 h-4 text-[#10B981]" />
                          Export VTube Studio Package (ZIP)
                        </button>
                      </div>

                    </div>
                  </div>
                )}

              </div>
            </div>
          ) : (
            /* Empty State Workspace Launcher */
            <div className="max-w-md text-center flex flex-col items-center gap-6">
              <div className="w-24 h-24 bg-white border-2 border-black flex items-center justify-center shadow-[4px_4px_0px_0px_rgba(0,0,0,1)]">
                <ImageIcon className="w-12 h-12 opacity-30" />
              </div>
              <div>
                <h2 className="text-2xl font-black uppercase tracking-tight mb-2">Live2D Studio Empty</h2>
                <p className="text-neutral-500 font-bold text-sm">Upload a portrait model character sheet or run our generative character model sheet maker to start separating layers for animation rigging.</p>
              </div>
              <div className="flex gap-4">
                <button 
                  onClick={() => setShowGenModal(true)}
                  className="px-6 py-2.5 font-mono text-xs font-black uppercase bg-[#10B981] hover:bg-[#0da5e9] border-2 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] transition-all"
                  id="empty-btn-generate"
                >
                  Start with AI Generate
                </button>
                <button 
                  onClick={() => fileInputRef.current?.click()}
                  className="px-6 py-2.5 font-mono text-xs font-black uppercase bg-white hover:bg-neutral-100 border-2 border-black shadow-[4px_4px_0px_0px_rgba(0,0,0,1)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] transition-all"
                  id="empty-btn-upload"
                >
                  Upload Local File
                </button>
              </div>
            </div>
          )}
        </main>

        {/* Right Sidebar - Layers and Part details */}
        <aside className="w-80 border-l-2 border-black bg-white flex flex-col shadow-[-2px_0px_0px_0px_rgba(0,0,0,0.05)]">
          
          {/* Active fine tuning sliders for selected layer */}
          <div className="border-b-2 border-black">
            {selectedLayer ? (
              <div className="p-4 space-y-4 bg-neutral-50">
                <div className="flex items-center justify-between">
                  <span className="bg-[#10B981] text-black px-2 py-0.5 border border-black font-mono text-[10px] font-black uppercase shadow-[1px_1px_0px_0px_rgba(0,0,0,1)]">
                    Tune Part Crop
                  </span>
                  <button 
                    onClick={() => setSelectedLayerId(null)}
                    className="text-xs font-mono font-black hover:underline uppercase"
                  >
                    Close [X]
                  </button>
                </div>

                <div className="space-y-3 font-mono text-[11px]">
                  <div>
                    <span className="font-bold block mb-1">PART NAME:</span>
                    <input 
                      type="text" 
                      value={selectedLayer.name}
                      onChange={(e) => {
                        const updatedName = e.target.value;
                        setLayers(prev => prev.map(l => l.id === selectedLayerId ? { ...l, name: updatedName, rigGroup: guessRigGroup(updatedName) } : l));
                      }}
                      className="w-full border-2 border-black px-2 py-1 bg-white font-bold focus:outline-none"
                    />
                  </div>

                  <div>
                    <span className="font-bold block mb-1">RIG ATTACHMENT GROUP:</span>
                    <select
                      value={selectedLayer.rigGroup || 'body'}
                      onChange={(e) => {
                        const val = e.target.value as any;
                        setLayers(prev => prev.map(l => l.id === selectedLayerId ? { ...l, rigGroup: val } : l));
                      }}
                      className="w-full border-2 border-black px-2 py-1.5 bg-white font-bold text-xs focus:outline-none"
                    >
                      <option value="head">Face Skin / Ears / Cheek Base</option>
                      <option value="face_detail">Mouth / Lips / Nose / Brows</option>
                      <option value="eye_l">Left Eye (Blink Left)</option>
                      <option value="eye_r">Right Eye (Blink Right)</option>
                      <option value="hair_front">Hair Front (Bangs)</option>
                      <option value="hair_middle">Hair Sides / Side Locks</option>
                      <option value="hair_back">Hair Back / Twintails</option>
                      <option value="body">Body / Arms / Legs / Shoulder</option>
                      <option value="ignore">Ignore (Exclude from Live rig)</option>
                    </select>
                  </div>

                  {/* Bounding box dynamic coordinates adjustment */}
                  <div className="space-y-1 bg-white p-2 border-2 border-black">
                    <span className="font-bold text-[9px] text-neutral-400 block uppercase">Manual Bounding Coordinates</span>
                    <div>
                      <div className="flex justify-between text-[10px]">
                        <span className="opacity-60">TOP BOUNDS (YMIN):</span>
                        <span className="font-bold">{selectedLayer.bbox[0]}</span>
                      </div>
                      <input 
                        type="range" min="0" max="1000" value={selectedLayer.bbox[0]}
                        onChange={(e) => handleCoordinateSliderChange(0, parseInt(e.target.value))}
                        className="w-full accent-black cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[10px]">
                        <span className="opacity-60">BOTTOM BOUNDS (YMAX):</span>
                        <span className="font-bold">{selectedLayer.bbox[2]}</span>
                      </div>
                      <input 
                        type="range" min="0" max="1000" value={selectedLayer.bbox[2]}
                        onChange={(e) => handleCoordinateSliderChange(2, parseInt(e.target.value))}
                        className="w-full accent-black cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[10px]">
                        <span className="opacity-60">LEFT BOUNDS (XMIN):</span>
                        <span className="font-bold">{selectedLayer.bbox[1]}</span>
                      </div>
                      <input 
                        type="range" min="0" max="1000" value={selectedLayer.bbox[1]}
                        onChange={(e) => handleCoordinateSliderChange(1, parseInt(e.target.value))}
                        className="w-full accent-black cursor-pointer"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[10px]">
                        <span className="opacity-60">RIGHT BOUNDS (XMAX):</span>
                        <span className="font-bold">{selectedLayer.bbox[3]}</span>
                      </div>
                      <input 
                        type="range" min="0" max="1000" value={selectedLayer.bbox[3]}
                        onChange={(e) => handleCoordinateSliderChange(3, parseInt(e.target.value))}
                        className="w-full accent-black cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* Dynamic Transparency threshold key */}
                  <div className="bg-white border-2 border-black p-2.5">
                    <div className="flex justify-between items-center mb-1">
                      <span className="font-bold text-[10px]">ALPHA CHROMATIC THRESHOLD:</span>
                      <span className="font-bold bg-[#10B981] px-1 border border-black text-[9px]">{selectedLayer.threshold}</span>
                    </div>
                    <input 
                      type="range" min="150" max="255" value={selectedLayer.threshold}
                      onChange={(e) => triggerRecrop(selectedLayer.id, selectedLayer.bbox, parseInt(e.target.value))}
                      className="w-full accent-black cursor-pointer"
                    />
                    <p className="text-[8px] opacity-55 leading-tight mt-1">Lower strips off-whites aggressively; higher retains fuzzy color points.</p>
                  </div>

                  {/* Direct layer actions */}
                  <div className="flex gap-2">
                    <button 
                      onClick={() => {
                        const link = document.createElement('a');
                        link.href = selectedLayer.imageUrl;
                        link.download = `${selectedLayer.name}.png`;
                        link.click();
                      }}
                      className="flex-1 py-1 bg-white border border-black font-mono text-[10px] font-bold uppercase hover:bg-neutral-50 shadow-[1.5px_1.5px_0px_0px_rgba(0,0,0,1)] active:translate-x-0.5 active:translate-y-0.5 text-center justify-center flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      PNG
                    </button>
                    <button 
                      onClick={() => {
                        setLayers(prev => prev.filter(l => l.id !== selectedLayerId));
                        setSelectedLayerId(null);
                        setCompiledAtlasUrl(null); // Reset atlas
                      }}
                      className="py-1 bg-red-100 hover:bg-red-200 border border-black font-mono text-[10px] font-bold text-red-600 uppercase shadow-[1.5px_1.5px_0px_0px_rgba(0,0,0,1)] active:translate-x-0.5 active:translate-y-0.5 w-12 flex items-center justify-center"
                      title="Discard layer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 text-center font-mono text-[11px] opacity-50 bg-neutral-50/50">
                Click any part bounding box or list layer below to fine-tune its bounds and transparent chroma threshold.
              </div>
            )}
          </div>

          <div className="p-3 border-b-2 border-black bg-neutral-100 flex items-center justify-between">
            <h3 className="font-mono font-black uppercase text-xs flex items-center gap-2">
              <Layers3 className="w-4 h-4 text-[#10B981]" />
              Rig Slices
            </h3>
            <span className="bg-black text-[#10B981] px-1.5 py-0.5 text-[9px] font-mono font-black rounded">
              {layers.length} SELECTED
            </span>
          </div>
          
          <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1.5 bg-neutral-50">
            {layers.length > 0 ? (
              layers.map((layer) => (
                <div 
                  key={layer.id}
                  className={`flex items-center gap-2.5 p-2 border-2 transition-all cursor-pointer ${selectedLayerId === layer.id ? 'border-black bg-[#10B981]/15 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]' : 'border-transparent hover:bg-white text-neutral-600 hover:text-black'}`}
                  onClick={() => setSelectedLayerId(layer.id)}
                >
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      setLayers(ls => ls.map(l => l.id === layer.id ? { ...l, isVisible: !l.isVisible } : l));
                    }}
                    className="w-6 h-6 flex items-center justify-center opacity-60 hover:opacity-100 border border-transparent hover:border-black rounded"
                  >
                    {layer.isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                  
                  <div className="w-10 h-10 bg-white overflow-hidden border-2 border-black/20 flex items-center justify-center bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] [background-size:6px_6px] shrink-0">
                    <img 
                      src={layer.imageUrl} 
                      alt={layer.name}
                      className="max-w-full max-h-full object-contain"
                    />
                  </div>
                  
                  <div className="flex-1 min-w-0">
                    <span className="block font-mono text-[10px] font-black uppercase truncate">{layer.name}</span>
                    <span className="inline-block mt-0.5 bg-black/10 text-neutral-700 text-[8px] px-1 py-0.2 font-mono font-bold uppercase rounded">
                      {layer.rigGroup || 'body'}
                    </span>
                  </div>
                  
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      const link = document.createElement('a');
                      link.href = layer.imageUrl;
                      link.download = `${layer.name}.png`;
                      link.click();
                    }}
                    className="w-6 h-6 flex items-center justify-center border border-black/20 hover:bg-[#10B981] hover:border-black rounded shrink-0 transition-colors"
                  >
                    <Download className="w-3 h-3" />
                  </button>
                  
                  <ChevronRight className="w-3 h-3 opacity-20" />
                </div>
              ))
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center opacity-40 py-20 text-center px-4">
                <Scissors className="w-7 h-7 mb-3 text-neutral-400" />
                <p className="text-xs font-mono font-bold uppercase tracking-tight">No layers sliced</p>
                {baseImage && (
                  <button 
                    onClick={analyzeLayers}
                    className="mt-4 px-3 py-1 bg-[#10B981] hover:bg-[#0ea5e9] border-2 border-black font-mono text-[9px] font-black uppercase shadow-[2.5px_2.5px_0px_0px_rgba(0,0,0,1)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] transition-all"
                  >
                    Auto-Cut Sheet
                  </button>
                )}
              </div>
            )}
          </div>
          
          {/* Quick Action Footer block */}
          <div className="p-4 border-t-2 border-black bg-white flex flex-col gap-2">
            {layers.length === 0 ? (
              <>
                <button 
                  disabled={!baseImage || isAnalyzing}
                  onClick={analyzeLayers}
                  className={`w-full py-2.5 font-mono text-xs font-black uppercase text-center flex items-center justify-center gap-1.5 border-2 border-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] transition-all ${
                    isAnalyzing 
                      ? 'bg-neutral-100 cursor-wait shadow-none text-neutral-400 border-neutral-300' 
                      : 'bg-[#10B981] hover:bg-[#0ea5e9]'
                  }`}
                  id="btn-auto-separate"
                >
                  {isAnalyzing ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Analyzing sheet...
                    </>
                  ) : (
                    <>
                      <Scissors className="w-3.5 h-3.5" />
                      Auto-Separate Layers
                    </>
                  )}
                </button>
                <p className="text-[9px] font-mono opacity-50 leading-tight block">
                  Autocutter segments background-less sheets into symmetry left/right eyes, brows, nose, mouth lips, and front/mid/back hair bangs.
                </p>
              </>
            ) : (
              <div className="space-y-2">
                <button 
                  onClick={() => {
                    setActiveTab('rigging');
                    setIsAutoAnimating(!isAutoAnimating);
                  }}
                  className={`w-full py-2.5 font-mono text-xs font-black uppercase text-center flex items-center justify-center gap-1.5 border-2 border-black shadow-[3px_3px_0px_0px_rgba(0,0,0,1)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)] transition-all ${
                    isAutoAnimating && activeTab === 'rigging' 
                      ? 'bg-red-400 text-black' 
                      : 'bg-[#10B981]'
                  }`}
                  id="btn-footer-live-rig"
                >
                  {isAutoAnimating && activeTab === 'rigging' ? (
                    <>
                      <Pause className="w-3.5 h-3.5 text-black shrink-0" />
                      Stop Rig Simulation
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 text-black shrink-0" />
                      Test Rig Simulation
                    </>
                  )}
                </button>
                
                <div className="flex gap-2">
                  <button 
                    onClick={analyzeLayers}
                    disabled={isAnalyzing}
                    className="flex-1 py-1 bg-white hover:bg-neutral-100 border-2 border-black font-mono text-[9px] font-black uppercase text-center justify-center flex items-center gap-1 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0px_0px_rgba(0,0,0,1)]"
                    title="Re-run Auto-Separator to overwrite layers"
                    id="btn-recut"
                  >
                    <RefreshCw className={`w-3 h-3 ${isAnalyzing ? 'animate-spin' : ''}`} /> 
                    Re-Cut Sheet
                  </button>
                  <button 
                    onClick={downloadVTuberPack}
                    className="flex-1 py-1 bg-black hover:bg-neutral-800 border-2 border-black font-mono text-[9px] font-black uppercase text-center justify-center flex items-center gap-1 text-white shadow-[2px_2px_0px_0px_rgba(16,185,129,1)] active:translate-x-0.5 active:translate-y-0.5"
                    id="btn-footer-export"
                  >
                    <Download className="w-3 h-3" /> EXPORT ZIP
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* AI Character Sheet Prompt Generator Modal */}
      <AnimatePresence>
        {showGenModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowGenModal(false)}
              className="absolute inset-0 bg-black/35 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="w-full max-w-lg bg-white border-4 border-black shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] relative z-10 p-8 font-mono"
            >
              <div className="mb-6">
                <div className="flex items-center gap-3 mb-2">
                  <Sparkles className="w-6 h-6 text-[#10B981]" />
                  <h2 className="text-2xl font-black uppercase tracking-tight">AI Character Forge</h2>
                </div>
                <p className="text-[11px] font-bold opacity-60">Generate a high-fidelity portrait character model sheet pre-optimized for automated layer segmentation.</p>
              </div>
              
              <form onSubmit={(e) => {
                e.preventDefault();
                generateCharacter(genPrompt);
              }}>
                <div className="mb-4">
                  <label className="text-[9px] font-bold uppercase opacity-55 mb-2 block">Quick Prompt Presets</label>
                  <div className="grid grid-cols-2 gap-2">
                    {SAMPLE_PROMPTS.map((sample, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setGenPrompt(sample)}
                        className={`text-[9.5px] border-2 border-black p-2 hover:bg-[#10B981]/25 text-left truncate transition-colors ${genPrompt === sample ? 'bg-[#10B981] font-bold' : 'bg-white'}`}
                        title={sample}
                      >
                        {sample}
                      </button>
                    ))}
                  </div>
                </div>

                <textarea 
                  name="prompt"
                  required
                  value={genPrompt}
                  onChange={(e) => setGenPrompt(e.target.value)}
                  placeholder="Describe your character sheet (e.g. Cyberpunk girl with green ponytails, white solid background...)"
                  className="w-full h-24 border-2 border-black p-3 text-xs focus:bg-[#10B981]/5 focus:outline-none mb-6 font-bold"
                />
                
                <div className="flex justify-end gap-3 font-bold text-xs">
                  <button 
                    type="button"
                    onClick={() => setShowGenModal(false)}
                    className="px-4 py-2 border-2 border-black bg-white hover:bg-neutral-100 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit"
                    className="px-6 py-2 border-2 border-black bg-black text-white hover:bg-neutral-800 shadow-[2px_2px_0px_0px_rgba(16,185,129,1)]"
                  >
                    Forge Model Sheet
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Model API Configuration Settings Modal */}
      <AnimatePresence>
        {showConfigModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowConfigModal(false)}
              className="absolute inset-0 bg-black/35 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="w-full max-w-lg bg-white border-4 border-black shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] relative z-10 p-8 font-mono"
            >
              <div className="mb-6">
                <div className="flex items-center gap-3 mb-2">
                  <Settings className="w-6 h-6 text-[#10B981]" />
                  <h2 className="text-2xl font-black uppercase tracking-tight">Model API Settings</h2>
                </div>
                <p className="text-[11px] font-bold opacity-60">
                  Select your preferred AI provider, choose the model, and insert your custom API Keys.
                </p>
              </div>

              <form onSubmit={(e) => {
                e.preventDefault();
                localStorage.setItem('vtuber_api_provider', provider);
                localStorage.setItem('vtuber_gemini_key', geminiKey);
                localStorage.setItem('vtuber_openai_key', openaiKey);
                localStorage.setItem('vtuber_gemini_model', geminiModel);
                localStorage.setItem('vtuber_openai_model', openaiModel);
                setShowConfigModal(false);
              }}>
                {/* Provider Selection */}
                <div className="mb-4">
                  <label className="text-[10px] font-black uppercase mb-1.5 block">AI Provider</label>
                  <div className="flex border-2 border-black shadow-[2px_2px_0px_0px_rgba(0,0,0,1)] bg-[#F4F3EF] p-1">
                    <button
                      type="button"
                      onClick={() => setProvider('gemini')}
                      className={`flex-1 py-1.5 text-xs font-black uppercase transition-colors ${provider === 'gemini' ? 'bg-white border-2 border-black shadow-[1px_1px_0px_0px_rgba(0,0,0,1)]' : 'opacity-60'}`}
                    >
                      Google Gemini
                    </button>
                    <button
                      type="button"
                      onClick={() => setProvider('openai')}
                      className={`flex-1 py-1.5 text-xs font-black uppercase transition-colors ${provider === 'openai' ? 'bg-white border-2 border-black shadow-[1px_1px_0px_0px_rgba(0,0,0,1)]' : 'opacity-60'}`}
                    >
                      OpenAI
                    </button>
                  </div>
                </div>

                {provider === 'gemini' ? (
                  <>
                    {/* Gemini Key */}
                    <div className="mb-4">
                      <label className="text-[10px] font-black uppercase mb-1 block">Custom Gemini API Key</label>
                      <input 
                        type="password"
                        value={geminiKey}
                        onChange={(e) => setGeminiKey(e.target.value)}
                        placeholder="Leave blank to use default system key"
                        className="w-full border-2 border-black p-2.5 text-xs focus:bg-[#10B981]/5 focus:outline-none font-bold"
                      />
                      <span className="text-[9px] text-neutral-500 mt-1 block">
                        Get yours at <a href="https://aistudio.google.com/" target="_blank" rel="noopener noreferrer" className="underline text-[#10B981] font-bold">Google AI Studio</a>.
                      </span>
                    </div>

                    {/* Gemini Model */}
                    <div className="mb-6">
                      <label className="text-[10px] font-black uppercase mb-1 block">Slicing Model</label>
                      <select
                        value={geminiModel}
                        onChange={(e) => setGeminiModel(e.target.value)}
                        className="w-full border-2 border-black p-2.5 text-xs bg-white focus:outline-none font-bold"
                      >
                        <option value="gemini-2.5-flash">gemini-2.5-flash (Fast & Accurate - Recommended)</option>
                        <option value="gemini-1.5-flash">gemini-1.5-flash (Legacy fallback)</option>
                        <option value="gemini-2.5-pro">gemini-2.5-pro (High intelligence)</option>
                        <option value="gemini-3.5-flash">gemini-3.5-flash (Latest Flash)</option>
                      </select>
                    </div>
                  </>
                ) : (
                  <>
                    {/* OpenAI Key */}
                    <div className="mb-4">
                      <label className="text-[10px] font-black uppercase mb-1 block">OpenAI API Key</label>
                      <input 
                        type="password"
                        required={provider === 'openai'}
                        value={openaiKey}
                        onChange={(e) => setOpenaiKey(e.target.value)}
                        placeholder="sk-..."
                        className="w-full border-2 border-black p-2.5 text-xs focus:bg-[#10B981]/5 focus:outline-none font-bold"
                      />
                      <span className="text-[9px] text-neutral-500 mt-1 block">
                        Required for OpenAI models. Get yours at <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener noreferrer" className="underline text-[#10B981] font-bold">OpenAI Platform</a>.
                      </span>
                    </div>

                    {/* OpenAI Model */}
                    <div className="mb-6">
                      <label className="text-[10px] font-black uppercase mb-1 block">Slicing Model</label>
                      <select
                        value={openaiModel}
                        onChange={(e) => setOpenaiModel(e.target.value)}
                        className="w-full border-2 border-black p-2.5 text-xs bg-white focus:outline-none font-bold"
                      >
                        <option value="gpt-4o-mini">gpt-4o-mini (Cost-effective & Fast)</option>
                        <option value="gpt-4o">gpt-4o (High Precision Slicing)</option>
                      </select>
                      <span className="text-[9px] text-neutral-500 mt-1.5 block">
                        Note: Image generation always uses <strong>DALL-E 3</strong> when using OpenAI provider.
                      </span>
                    </div>
                  </>
                )}

                <div className="flex justify-end gap-3 font-bold text-xs pt-4 border-t-2 border-black">
                  <button 
                    type="button"
                    onClick={() => setShowConfigModal(false)}
                    className="px-4 py-2 border-2 border-black bg-white hover:bg-neutral-100 shadow-[2px_2px_0px_0px_rgba(0,0,0,1)]"
                  >
                    Cancel
                  </button>
                  <button 
                    type="submit"
                    className="px-6 py-2 border-2 border-black bg-black text-white hover:bg-neutral-800 shadow-[2px_2px_0px_0px_rgba(16,185,129,1)]"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Generating Overlay Loading Panel */}
      <AnimatePresence>
        {isGenerating && (
          <div className="fixed inset-0 z-[60] bg-black/90 flex flex-col items-center justify-center text-white font-mono">
            <motion.div 
              animate={{ 
                rotate: 360,
                scale: [1, 1.1, 1],
              }}
              transition={{ repeat: Infinity, duration: 1.4 }}
              className="w-16 h-16 border-8 border-[#10B981] border-t-white rounded-full mb-6 shadow-[0_0_30px_rgba(16,185,129,0.5)]" 
            />
            <h2 className="text-2xl font-black uppercase tracking-tight mb-2 animate-pulse">Running Generative Model Forge...</h2>
            <p className="text-[10px] tracking-widest opacity-60 uppercase">Gemini Generative Engine • Slicing high resolution sheet</p>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
