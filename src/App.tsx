/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { 
  Activity, 
  Play, 
  Pause, 
  Square, 
  History as HistoryIcon, 
  TrendingUp, 
  MapPin, 
  Clock, 
  Zap, 
  ChevronRight,
  Trash2,
  Settings,
  X,
  Navigation,
  Target,
  Plus
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  LineChart, 
  Line, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer,
  AreaChart,
  Area
} from 'recharts';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { format, startOfDay, startOfWeek, startOfMonth, isAfter } from 'date-fns';

import { ActivityRecord, CurrentRunState, LocationPoint, SpeedSample, Goal } from './types';
import { calculateDistance, formatDuration, formatDistance, formatSpeed } from './utils';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const STORAGE_KEY = 'pulse_health_history';
const GOALS_STORAGE_KEY = 'pulse_health_goals';

/**
 * A custom 2D path visualizer that renders GPS coordinates onto an SVG canvas.
 * No external API keys required.
 */
function PathVisualizer({ path, className }: { path: LocationPoint[], className?: string }) {
  const svgRef = useRef<SVGSVGElement>(null);

  const points = useMemo(() => {
    if (path.length === 0) return [];
    
    // Find bounds
    let minLat = path[0].latitude;
    let maxLat = path[0].latitude;
    let minLng = path[0].longitude;
    let maxLng = path[0].longitude;

    path.forEach(p => {
      minLat = Math.min(minLat, p.latitude);
      maxLat = Math.max(maxLat, p.latitude);
      minLng = Math.min(minLng, p.longitude);
      maxLng = Math.max(maxLng, p.longitude);
    });

    const latRange = maxLat - minLat || 0.0001;
    const lngRange = maxLng - minLng || 0.0001;

    // Padding for the SVG
    const padding = 20;
    const width = 300;
    const height = 300;
    const innerWidth = width - padding * 2;
    const innerHeight = height - padding * 2;

    // Scale and flip Y (latitude increases upwards, SVG Y increases downwards)
    return path.map(p => ({
      x: padding + ((p.longitude - minLng) / lngRange) * innerWidth,
      y: padding + (1 - (p.latitude - minLat) / latRange) * innerHeight
    }));
  }, [path]);

  if (path.length < 2) {
    return (
      <div className={cn("flex items-center justify-center bg-gray-50 rounded-3xl border border-black/5", className)}>
        <div className="text-center text-gray-300">
          <Navigation size={32} className="mx-auto mb-2 opacity-20" />
          <p className="text-xs">Waiting for movement...</p>
        </div>
      </div>
    );
  }

  const pathData = `M ${points.map(p => `${p.x},${p.y}`).join(' L ')}`;

  return (
    <div className={cn("bg-gray-50 rounded-3xl border border-black/5 overflow-hidden relative", className)}>
      <svg 
        viewBox="0 0 300 300" 
        className="w-full h-full"
        preserveAspectRatio="xMidYMid meet"
      >
        <path
          d={pathData}
          fill="none"
          stroke="#10b981"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="drop-shadow-sm"
        />
        {/* Start Point */}
        <circle cx={points[0].x} cy={points[0].y} r="6" fill="#3b82f6" stroke="white" strokeWidth="2" />
        {/* End Point */}
        <circle cx={points[points.length - 1].x} cy={points[points.length - 1].y} r="6" fill="#ef4444" stroke="white" strokeWidth="2" />
      </svg>
      <div className="absolute bottom-4 right-4 flex gap-2">
        <span className="flex items-center gap-1 text-[10px] font-bold text-blue-500 uppercase bg-white/80 backdrop-blur px-2 py-1 rounded-full border border-black/5">Start</span>
        <span className="flex items-center gap-1 text-[10px] font-bold text-red-500 uppercase bg-white/80 backdrop-blur px-2 py-1 rounded-full border border-black/5">End</span>
      </div>
    </div>
  );
}

export default function App() {
  const [history, setHistory] = useState<ActivityRecord[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [selectedActivityType, setSelectedActivityType] = useState<'run' | 'walk' | 'cycle'>('run');
  const [view, setView] = useState<'dashboard' | 'tracking' | 'history'>('dashboard');
  const [selectedActivity, setSelectedActivity] = useState<ActivityRecord | null>(null);
  const [isGoalModalOpen, setIsGoalModalOpen] = useState(false);
  const [currentRun, setCurrentRun] = useState<CurrentRunState>({
    isActive: false,
    isPaused: false,
    startTime: null,
    elapsedTime: 0,
    distance: 0,
    path: [],
    speedSamples: []
  });

  const watchId = useRef<number | null>(null);
  const timerId = useRef<number | null>(null);

  // Load history and goals from localStorage
  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      try {
        setHistory(JSON.parse(saved));
      } catch (e) {
        console.error('Failed to load history', e);
      }
    }
    const savedGoals = localStorage.getItem(GOALS_STORAGE_KEY);
    if (savedGoals) {
      try {
        setGoals(JSON.parse(savedGoals));
      } catch (e) {
        console.error('Failed to load goals', e);
      }
    }
  }, []);

  // Save history to localStorage
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
  }, [history]);

  // Save goals to localStorage
  useEffect(() => {
    localStorage.setItem(GOALS_STORAGE_KEY, JSON.stringify(goals));
  }, [goals]);

  // Timer logic
  useEffect(() => {
    if (currentRun.isActive && !currentRun.isPaused) {
      timerId.current = window.setInterval(() => {
        setCurrentRun(prev => ({
          ...prev,
          elapsedTime: prev.elapsedTime + 1
        }));
      }, 1000);
    } else {
      if (timerId.current) clearInterval(timerId.current);
    }
    return () => {
      if (timerId.current) clearInterval(timerId.current);
    };
  }, [currentRun.isActive, currentRun.isPaused]);

  // Geolocation logic
  const startTracking = useCallback(() => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser');
      return;
    }

    watchId.current = navigator.geolocation.watchPosition(
      (position) => {
        const { latitude, longitude, speed } = position.coords;
        const newPoint: LocationPoint = {
          latitude,
          longitude,
          timestamp: Date.now()
        };

        setCurrentRun(prev => {
          if (!prev.isActive || prev.isPaused) return prev;

          let newDistance = prev.distance;
          if (prev.path.length > 0) {
            const lastPoint = prev.path[prev.path.length - 1];
            const d = calculateDistance(
              lastPoint.latitude,
              lastPoint.longitude,
              newPoint.latitude,
              newPoint.longitude
            );
            // Filter out noise (less than 2 meters)
            if (d > 2) {
              newDistance += d;
            }
          }

          const newSpeedSample: SpeedSample = {
            speed: speed || 0,
            timestamp: Date.now()
          };

          return {
            ...prev,
            distance: newDistance,
            path: [...prev.path, newPoint],
            speedSamples: [...prev.speedSamples, newSpeedSample]
          };
        });
      },
      (error) => {
        console.error('Geolocation error:', error);
      },
      {
        enableHighAccuracy: true,
        timeout: 5000,
        maximumAge: 0
      }
    );
  }, []);

  const stopTracking = useCallback(() => {
    if (watchId.current !== null) {
      navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
    }
  }, []);

  const handleStart = () => {
    setCurrentRun({
      isActive: true,
      isPaused: false,
      startTime: Date.now(),
      elapsedTime: 0,
      distance: 0,
      path: [],
      speedSamples: []
    });
    setView('tracking');
    startTracking();
  };

  const handlePause = () => {
    setCurrentRun(prev => ({ ...prev, isPaused: !prev.isPaused }));
  };

  const handleStop = () => {
    stopTracking();
    
    if (currentRun.distance > 10) { // Only save if more than 10 meters
      const newRecord: ActivityRecord = {
        id: crypto.randomUUID(),
        type: selectedActivityType,
        startTime: currentRun.startTime!,
        endTime: Date.now(),
        duration: currentRun.elapsedTime,
        distance: currentRun.distance,
        averageSpeed: currentRun.distance / (currentRun.elapsedTime || 1),
        path: currentRun.path,
        speedSamples: currentRun.speedSamples
      };
      setHistory(prev => [newRecord, ...prev]);
    }

    setCurrentRun({
      isActive: false,
      isPaused: false,
      startTime: null,
      elapsedTime: 0,
      distance: 0,
      path: [],
      speedSamples: []
    });
    setView('dashboard');
  };

  const deleteRecord = (id: string) => {
    setHistory(prev => prev.filter(r => r.id !== id));
  };

  const addGoal = (goal: Omit<Goal, 'id' | 'createdAt'>) => {
    const newGoal: Goal = {
      ...goal,
      id: crypto.randomUUID(),
      createdAt: Date.now()
    };
    setGoals(prev => [...prev, newGoal]);
    setIsGoalModalOpen(false);
  };

  const deleteGoal = (id: string) => {
    setGoals(prev => prev.filter(g => g.id !== id));
  };

  const calculateGoalProgress = (goal: Goal) => {
    const now = new Date();
    let startDate: Date;

    switch (goal.period) {
      case 'daily': startDate = startOfDay(now); break;
      case 'weekly': startDate = startOfWeek(now); break;
      case 'monthly': startDate = startOfMonth(now); break;
    }

    const relevantActivities = history.filter(r => isAfter(new Date(r.startTime), startDate));
    
    const current = relevantActivities.reduce((acc, curr) => {
      return acc + (goal.type === 'distance' ? curr.distance : curr.duration);
    }, 0);

    return Math.min(100, (current / goal.target) * 100);
  };

  const totalDistance = history.reduce((acc, curr) => acc + curr.distance, 0);
  const totalDuration = history.reduce((acc, curr) => acc + curr.duration, 0);
  const avgSpeed = history.length > 0 ? totalDistance / (totalDuration || 1) : 0;

  // Chart data
  const chartData = history.slice(0, 7).reverse().map(r => ({
    date: format(r.startTime, 'MMM d'),
    distance: Number((r.distance / 1000).toFixed(2))
  }));

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F] font-sans selection:bg-emerald-100">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-white/80 backdrop-blur-md border-b border-black/5 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 bg-emerald-500 rounded-lg flex items-center justify-center text-white shadow-lg shadow-emerald-200">
            <Activity size={20} />
          </div>
          <h1 className="text-xl font-semibold tracking-tight">Pulse</h1>
        </div>
        <div className="flex items-center gap-4">
          <button 
            onClick={() => setView('dashboard')}
            className={cn(
              "p-2 rounded-full transition-colors",
              view === 'dashboard' ? "bg-emerald-50 text-emerald-600" : "hover:bg-gray-100"
            )}
          >
            <TrendingUp size={20} />
          </button>
          <button 
            onClick={() => setView('history')}
            className={cn(
              "p-2 rounded-full transition-colors",
              view === 'history' ? "bg-emerald-50 text-emerald-600" : "hover:bg-gray-100"
            )}
          >
            <HistoryIcon size={20} />
          </button>
          <button className="p-2 rounded-full hover:bg-gray-100">
            <Settings size={20} />
          </button>
        </div>
      </header>

      <main className="max-w-2xl mx-auto p-6 pb-32">
        <AnimatePresence mode="wait">
          {view === 'dashboard' && (
            <motion.div
              key="dashboard"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8"
            >
              {/* Summary Stats */}
              <section className="grid grid-cols-2 gap-4">
                <div className="bg-white p-6 rounded-3xl shadow-sm border border-black/5">
                  <p className="text-xs font-medium text-gray-500 uppercase tracking-wider mb-1">Total Distance</p>
                  <p className="text-3xl font-light">{formatDistance(totalDistance)}</p>
                </div>
                <div className="bg-white p-6 rounded-3xl shadow-sm border border-black/5">
                  <p className="text-xs font-medium text-gray-500 uppercase tracking-wider mb-1">Avg Speed</p>
                  <p className="text-3xl font-light">{formatSpeed(avgSpeed)}</p>
                </div>
              </section>

              {/* Activity Type Selector */}
              <section className="space-y-3">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest px-1">Activity Mode</p>
                <div className="flex gap-2 bg-white p-1.5 rounded-2xl border border-black/5 shadow-sm">
                  {[
                    { id: 'run', label: 'Running', icon: Activity },
                    { id: 'walk', label: 'Walking', icon: Navigation },
                  ].map((mode) => (
                    <button
                      key={mode.id}
                      onClick={() => setSelectedActivityType(mode.id as any)}
                      className={cn(
                        "flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-medium transition-all",
                        selectedActivityType === mode.id 
                          ? "bg-emerald-500 text-white shadow-md shadow-emerald-100" 
                          : "text-gray-500 hover:bg-gray-50"
                      )}
                    >
                      <mode.icon size={16} />
                      {mode.label}
                    </button>
                  ))}
                </div>
              </section>

              {/* Goals Section */}
              <section className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold flex items-center gap-2">
                    <Target size={18} className="text-emerald-500" />
                    Your Goals
                  </h2>
                  <button 
                    onClick={() => setIsGoalModalOpen(true)}
                    className="p-1.5 bg-emerald-50 text-emerald-600 rounded-full hover:bg-emerald-100 transition-colors"
                  >
                    <Plus size={16} />
                  </button>
                </div>
                
                {goals.length === 0 ? (
                  <div className="bg-white p-6 rounded-3xl border border-dashed border-gray-200 text-center">
                    <p className="text-sm text-gray-400">No goals set yet. Start by adding one!</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {goals.map(goal => (
                      <GoalCard 
                        key={goal.id} 
                        goal={goal} 
                        progress={calculateGoalProgress(goal)} 
                        onDelete={deleteGoal}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* Chart */}
              {chartData.length > 0 && (
                <section className="bg-white p-6 rounded-3xl shadow-sm border border-black/5">
                  <div className="flex items-center justify-between mb-6">
                    <h2 className="font-semibold">Weekly Progress</h2>
                    <p className="text-xs text-gray-400">Distance (km)</p>
                  </div>
                  <div className="h-48 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData}>
                        <defs>
                          <linearGradient id="colorDist" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#10b981" stopOpacity={0.3}/>
                            <stop offset="95%" stopColor="#10b981" stopOpacity={0}/>
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                        <XAxis 
                          dataKey="date" 
                          axisLine={false} 
                          tickLine={false} 
                          tick={{ fontSize: 10, fill: '#9ca3af' }} 
                        />
                        <YAxis 
                          hide 
                        />
                        <Tooltip 
                          contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }}
                        />
                        <Area 
                          type="monotone" 
                          dataKey="distance" 
                          stroke="#10b981" 
                          strokeWidth={2}
                          fillOpacity={1} 
                          fill="url(#colorDist)" 
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </section>
              )}

              {/* Start Action */}
              <section className="flex flex-col items-center justify-center py-12 space-y-6">
                <div className="relative">
                  <motion.div 
                    animate={{ scale: [1, 1.1, 1] }}
                    transition={{ duration: 2, repeat: Infinity }}
                    className="absolute inset-0 bg-emerald-400/20 rounded-full blur-2xl"
                  />
                  <button 
                    onClick={handleStart}
                    className="relative w-24 h-24 bg-emerald-500 rounded-full flex items-center justify-center text-white shadow-xl shadow-emerald-200 hover:scale-105 transition-transform active:scale-95 group"
                  >
                    <Play size={32} fill="currentColor" className="ml-1 group-hover:scale-110 transition-transform" />
                  </button>
                </div>
                <div className="text-center">
                  <h3 className="text-lg font-medium">Start New Activity</h3>
                  <p className="text-sm text-gray-500">Ready for your daily run?</p>
                </div>
              </section>

              {/* Recent History Preview */}
              {history.length > 0 && (
                <section className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-semibold">Recent Activities</h2>
                    <button onClick={() => setView('history')} className="text-sm text-emerald-600 font-medium">View All</button>
                  </div>
                  <div className="space-y-3">
                    {history.slice(0, 3).map(record => (
                      <ActivityItem 
                        key={record.id} 
                        record={record} 
                        onDelete={deleteRecord} 
                        onClick={() => setSelectedActivity(record)}
                      />
                    ))}
                  </div>
                </section>
              )}
            </motion.div>
          )}

          {view === 'tracking' && (
            <motion.div
              key="tracking"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.05 }}
              className="flex flex-col items-center justify-center space-y-8 py-6"
            >
              {/* 2D Path Visualizer */}
              <PathVisualizer path={currentRun.path} className="w-full h-80" />

              {/* Live Stats */}
              <div className="text-center space-y-2">
                <p className="text-sm font-medium text-gray-400 uppercase tracking-widest">Duration</p>
                <p className="text-6xl font-light tabular-nums">{formatDuration(currentRun.elapsedTime)}</p>
              </div>

              <div className="grid grid-cols-2 w-full gap-8">
                <div className="text-center space-y-1">
                  <p className="text-xs font-medium text-gray-400 uppercase tracking-widest">Distance</p>
                  <p className="text-3xl font-light tabular-nums">{formatDistance(currentRun.distance)}</p>
                </div>
                <div className="text-center space-y-1">
                  <p className="text-xs font-medium text-gray-400 uppercase tracking-widest">Speed</p>
                  <p className="text-3xl font-light tabular-nums">
                    {formatSpeed(currentRun.distance / (currentRun.elapsedTime || 1))}
                  </p>
                </div>
              </div>

              {/* Controls */}
              <div className="flex items-center gap-8 pt-6">
                <button 
                  onClick={handlePause}
                  className={cn(
                    "w-16 h-16 rounded-full flex items-center justify-center transition-all active:scale-90",
                    currentRun.isPaused 
                      ? "bg-emerald-500 text-white shadow-lg shadow-emerald-200" 
                      : "bg-white text-gray-600 border border-black/5 shadow-sm"
                  )}
                >
                  {currentRun.isPaused ? <Play size={24} fill="currentColor" /> : <Pause size={24} fill="currentColor" />}
                </button>
                <button 
                  onClick={handleStop}
                  className="w-20 h-20 bg-red-500 text-white rounded-full flex items-center justify-center shadow-xl shadow-red-200 hover:scale-105 transition-transform active:scale-90"
                >
                  <Square size={28} fill="currentColor" />
                </button>
              </div>

              {/* Location Indicator */}
              <div className="flex items-center gap-2 text-xs text-gray-400 bg-white px-4 py-2 rounded-full border border-black/5">
                <div className={cn(
                  "w-2 h-2 rounded-full animate-pulse",
                  currentRun.isPaused ? "bg-amber-400" : "bg-emerald-500"
                )} />
                {currentRun.isPaused ? "Paused" : "Tracking Location"}
              </div>
            </motion.div>
          )}

          {view === 'history' && (
            <motion.div
              key="history"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-6"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-2xl font-semibold">Activity History</h2>
                <p className="text-sm text-gray-500">{history.length} activities</p>
              </div>
              
              <div className="space-y-4">
                {history.length === 0 ? (
                  <div className="text-center py-20 bg-white rounded-3xl border border-dashed border-gray-200">
                    <Activity className="mx-auto text-gray-300 mb-4" size={48} />
                    <p className="text-gray-500">No activities recorded yet.</p>
                  </div>
                ) : (
                  history.map(record => (
                    <ActivityItem 
                      key={record.id} 
                      record={record} 
                      onDelete={deleteRecord} 
                      onClick={() => setSelectedActivity(record)}
                    />
                  ))
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Activity Details Modal */}
      <AnimatePresence>
        {selectedActivity && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-6"
          >
            <motion.div 
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              className="bg-white w-full max-w-2xl h-[90vh] sm:h-auto sm:max-h-[90vh] rounded-t-[32px] sm:rounded-[32px] overflow-hidden flex flex-col"
            >
              <div className="p-6 border-b border-black/5 flex items-center justify-between bg-white sticky top-0 z-10">
                <div>
                  <h3 className="text-xl font-semibold">{format(selectedActivity.startTime, 'EEEE, MMM d')}</h3>
                  <p className="text-sm text-gray-500">{format(selectedActivity.startTime, 'h:mm a')}</p>
                </div>
                <button 
                  onClick={() => setSelectedActivity(null)}
                  className="p-2 bg-gray-100 rounded-full hover:bg-gray-200 transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-8">
                {/* 2D Path View */}
                <PathVisualizer path={selectedActivity.path} className="h-64" />

                {/* Stats Grid */}
                <div className="grid grid-cols-3 gap-4">
                  <div className="bg-gray-50 p-4 rounded-2xl text-center">
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Distance</p>
                    <p className="text-xl font-medium">{formatDistance(selectedActivity.distance)}</p>
                  </div>
                  <div className="bg-gray-50 p-4 rounded-2xl text-center">
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Time</p>
                    <p className="text-xl font-medium">{formatDuration(selectedActivity.duration)}</p>
                  </div>
                  <div className="bg-gray-50 p-4 rounded-2xl text-center">
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-1">Avg Speed</p>
                    <p className="text-xl font-medium">{formatSpeed(selectedActivity.averageSpeed)}</p>
                  </div>
                </div>

                {/* Speed List / Chart */}
                <div className="space-y-4">
                  <h4 className="font-semibold flex items-center gap-2">
                    <Zap size={18} className="text-amber-500" />
                    Speed Profile
                  </h4>
                  {selectedActivity.speedSamples.length > 0 ? (
                    <div className="h-40 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={selectedActivity.speedSamples.map((s, i) => ({ time: i, speed: Number((s.speed * 3.6).toFixed(1)) }))}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                          <XAxis hide />
                          <YAxis hide />
                          <Tooltip />
                          <Line type="monotone" dataKey="speed" stroke="#f59e0b" strokeWidth={2} dot={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  ) : (
                    <p className="text-sm text-gray-400 italic">No speed samples recorded</p>
                  )}

                  {/* Speed List */}
                  <div className="bg-gray-50 rounded-2xl overflow-hidden">
                    <div className="max-h-48 overflow-y-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-gray-100 text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                          <tr>
                            <th className="px-4 py-2">Time</th>
                            <th className="px-4 py-2">Speed</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                          {selectedActivity.speedSamples.filter((_, i) => i % 5 === 0).map((sample, i) => (
                            <tr key={i}>
                              <td className="px-4 py-2 text-gray-500">{format(sample.timestamp, 'HH:mm:ss')}</td>
                              <td className="px-4 py-2 font-medium">{formatSpeed(sample.speed)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Quick Start Floating Button (only on dashboard) */}
      {view === 'dashboard' && (
        <div className="fixed bottom-8 left-1/2 -translate-x-1/2 z-50">
          <button 
            onClick={handleStart}
            className="bg-black text-white px-8 py-4 rounded-full font-medium shadow-2xl flex items-center gap-3 hover:scale-105 transition-transform active:scale-95"
          >
            <Play size={18} fill="currentColor" />
            Quick Start
          </button>
        </div>
      )}

      {/* Goal Creation Modal */}
      <GoalModal 
        isOpen={isGoalModalOpen} 
        onClose={() => setIsGoalModalOpen(false)} 
        onAdd={addGoal} 
      />
    </div>
  );
}

function GoalCard({ goal, progress, onDelete }: { goal: Goal, progress: number, onDelete: (id: string) => void, key?: React.Key }) {
  return (
    <div className="bg-white p-5 rounded-3xl shadow-sm border border-black/5 relative group">
      <button 
        onClick={() => onDelete(goal.id)}
        className="absolute top-3 right-3 p-1.5 text-gray-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
      >
        <Trash2 size={14} />
      </button>
      
      <div className="flex items-center gap-3 mb-4">
        <div className={cn(
          "w-10 h-10 rounded-xl flex items-center justify-center",
          goal.type === 'distance' ? "bg-blue-50 text-blue-500" : "bg-amber-50 text-amber-500"
        )}>
          {goal.type === 'distance' ? <MapPin size={20} /> : <Clock size={20} />}
        </div>
        <div>
          <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">{goal.period}</p>
          <p className="text-sm font-semibold">
            {goal.type === 'distance' ? formatDistance(goal.target) : formatDuration(goal.target)}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex justify-between text-[10px] font-bold uppercase tracking-wider text-gray-400">
          <span>Progress</span>
          <span>{Math.round(progress)}%</span>
        </div>
        <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
          <motion.div 
            initial={{ width: 0 }}
            animate={{ width: `${progress}%` }}
            className={cn(
              "h-full rounded-full",
              progress >= 100 ? "bg-emerald-500" : "bg-emerald-400"
            )}
          />
        </div>
      </div>
    </div>
  );
}

function GoalModal({ isOpen, onClose, onAdd }: { isOpen: boolean, onClose: () => void, onAdd: (goal: Omit<Goal, 'id' | 'createdAt'>) => void }) {
  const [type, setType] = useState<'distance' | 'duration'>('distance');
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [value, setValue] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const target = type === 'distance' ? parseFloat(value) * 1000 : parseInt(value) * 60;
    if (isNaN(target) || target <= 0) return;
    onAdd({ type, period, target });
    setValue('');
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-sm flex items-center justify-center p-6"
        >
          <motion.div 
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.9, opacity: 0 }}
            className="bg-white w-full max-w-md rounded-[32px] p-8 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-8">
              <h3 className="text-xl font-semibold">Set New Goal</h3>
              <button onClick={onClose} className="p-2 bg-gray-100 rounded-full hover:bg-gray-200">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="space-y-3">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Goal Type</p>
                <div className="flex gap-2">
                  <button 
                    type="button"
                    onClick={() => setType('distance')}
                    className={cn(
                      "flex-1 py-3 rounded-2xl text-sm font-medium transition-all",
                      type === 'distance' ? "bg-emerald-500 text-white shadow-lg shadow-emerald-200" : "bg-gray-50 text-gray-500"
                    )}
                  >
                    Distance
                  </button>
                  <button 
                    type="button"
                    onClick={() => setType('duration')}
                    className={cn(
                      "flex-1 py-3 rounded-2xl text-sm font-medium transition-all",
                      type === 'duration' ? "bg-emerald-500 text-white shadow-lg shadow-emerald-200" : "bg-gray-50 text-gray-500"
                    )}
                  >
                    Time
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">Period</p>
                <div className="flex gap-2">
                  {['daily', 'weekly', 'monthly'].map((p) => (
                    <button 
                      key={p}
                      type="button"
                      onClick={() => setPeriod(p as any)}
                      className={cn(
                        "flex-1 py-3 rounded-2xl text-xs font-medium capitalize transition-all",
                        period === p ? "bg-emerald-500 text-white shadow-lg shadow-emerald-200" : "bg-gray-50 text-gray-500"
                      )}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">
                  Target {type === 'distance' ? '(km)' : '(minutes)'}
                </p>
                <input 
                  type="number" 
                  step="0.1"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder={type === 'distance' ? "e.g. 5.0" : "e.g. 30"}
                  className="w-full bg-gray-50 border-none rounded-2xl p-4 text-lg focus:ring-2 focus:ring-emerald-500 transition-all"
                  required
                />
              </div>

              <button 
                type="submit"
                className="w-full bg-black text-white py-4 rounded-2xl font-semibold shadow-xl hover:scale-[1.02] transition-transform active:scale-95"
              >
                Create Goal
              </button>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

interface ActivityItemProps {
  record: ActivityRecord;
  onDelete: (id: string) => void;
  onClick: () => void;
  key?: React.Key;
}

function ActivityItem({ record, onDelete, onClick }: ActivityItemProps) {
  return (
    <motion.div 
      layout
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      onClick={onClick}
      className="bg-white p-4 rounded-2xl shadow-sm border border-black/5 flex items-center justify-between group cursor-pointer hover:border-emerald-200 transition-colors"
    >
      <div className="flex items-center gap-4">
        <div className="w-12 h-12 bg-gray-50 rounded-xl flex items-center justify-center text-gray-400">
          {record.type === 'run' ? <Activity size={24} /> : <Navigation size={24} />}
        </div>
        <div>
          <h4 className="font-medium text-sm">{format(record.startTime, 'EEEE, MMM d')}</h4>
          <div className="flex items-center gap-3 text-xs text-gray-500 mt-1">
            <span className="flex items-center gap-1"><Clock size={12} /> {formatDuration(record.duration)}</span>
            <span className="flex items-center gap-1"><MapPin size={12} /> {formatDistance(record.distance)}</span>
            <span className="flex items-center gap-1"><Zap size={12} /> {formatSpeed(record.averageSpeed)}</span>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button 
          onClick={(e) => {
            e.stopPropagation();
            onDelete(record.id);
          }}
          className="p-2 text-gray-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all opacity-0 group-hover:opacity-100"
        >
          <Trash2 size={18} />
        </button>
        <ChevronRight size={20} className="text-gray-300" />
      </div>
    </motion.div>
  );
}
