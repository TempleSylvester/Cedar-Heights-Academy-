import { useState } from 'react';
import { Clock, MapPin, User, Plus, Trash2, Pencil, X } from 'lucide-react';
import type { DayOfWeek, Subject, TimetableSlot } from '../types/school';

const DAYS: DayOfWeek[] = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

// Distinct, vibrant color-coding per day of the week for instant readability
const DAY_STYLE: Record<
  DayOfWeek,
  {
    pillActive: string;
    headerBg: string;
    accentText: string;
    cardBorder: string;
    dot: string;
    slotHover: string;
  }
> = {
  Monday: {
    pillActive: 'bg-[#7C4DFF] text-white shadow-lg shadow-[#7C4DFF]/30',
    headerBg: 'from-[#5E2FD6]/35 to-[#1D1040]',
    accentText: 'text-[#C4B5FD]',
    cardBorder: 'border-[#7C4DFF]/45',
    dot: 'bg-[#7C4DFF]',
    slotHover: 'hover:border-[#A78BFA] hover:bg-[#271556]',
  },
  Tuesday: {
    pillActive: 'bg-[#F5B71A] text-[#1D0B44] shadow-lg shadow-[#F5B71A]/25',
    headerBg: 'from-[#F5B71A]/28 to-[#1D1040]',
    accentText: 'text-[#FDE047]',
    cardBorder: 'border-[#F5B71A]/45',
    dot: 'bg-[#F5B71A]',
    slotHover: 'hover:border-[#F8C42F] hover:bg-[#2A1D12]',
  },
  Wednesday: {
    pillActive: 'bg-[#E02E8C] text-white shadow-lg shadow-[#E02E8C]/30',
    headerBg: 'from-[#E02E8C]/30 to-[#1D1040]',
    accentText: 'text-[#F9A8D4]',
    cardBorder: 'border-[#E02E8C]/45',
    dot: 'bg-[#E02E8C]',
    slotHover: 'hover:border-[#F472B6] hover:bg-[#2E122B]',
  },
  Thursday: {
    pillActive: 'bg-[#38BDF8] text-[#082F49] shadow-lg shadow-[#38BDF8]/25',
    headerBg: 'from-[#38BDF8]/25 to-[#1D1040]',
    accentText: 'text-[#7DD3FC]',
    cardBorder: 'border-[#38BDF8]/45',
    dot: 'bg-[#38BDF8]',
    slotHover: 'hover:border-[#7DD3FC] hover:bg-[#11243C]',
  },
  Friday: {
    pillActive: 'bg-[#2DD487] text-[#052E1C] shadow-lg shadow-[#2DD487]/25',
    headerBg: 'from-[#2DD487]/25 to-[#1D1040]',
    accentText: 'text-[#6EE7B7]',
    cardBorder: 'border-[#2DD487]/45',
    dot: 'bg-[#2DD487]',
    slotHover: 'hover:border-[#6EE7B7] hover:bg-[#0E2920]',
  },
};

function getTodayName(): DayOfWeek | null {
  const idx = new Date().getDay();
  if (idx >= 1 && idx <= 5) return DAYS[idx - 1];
  return null;
}

interface InteractiveTimetableProps {
  slots: TimetableSlot[];
  subjects?: Subject[];
  classLabel?: string;
  adminEditMode?: boolean;
  onAddSlot?: (slot: Omit<TimetableSlot, 'id'>) => Promise<void>;
  onUpdateSlot?: (slotId: string, patch: Partial<TimetableSlot>) => Promise<void>;
  onDeleteSlot?: (slotId: string) => Promise<void>;
  classId?: string;
}

export function InteractiveTimetable({
  slots,
  subjects = [],
  classLabel,
  adminEditMode = false,
  onAddSlot,
  onUpdateSlot,
  onDeleteSlot,
  classId,
}: InteractiveTimetableProps) {
  const todayName = getTodayName();
  const [selectedDay, setSelectedDay] = useState<'All' | DayOfWeek>(todayName || 'All');
  const [inspected, setInspected] = useState<TimetableSlot | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingSlot, setEditingSlot] = useState<TimetableSlot | null>(null);
  const [form, setForm] = useState({
    day: 'Monday' as DayOfWeek,
    startTime: '08:00',
    endTime: '08:45',
    subjectId: subjects[0]?.id || '',
    subjectName: subjects[0]?.name || '',
    teacherName: '',
    room: '',
  });
  const [saving, setSaving] = useState(false);

  const visibleDays = selectedDay === 'All' ? DAYS : [selectedDay];

  function openNew(day: DayOfWeek) {
    setEditingSlot(null);
    setForm({
      day,
      startTime: '08:00',
      endTime: '08:45',
      subjectId: subjects[0]?.id || '',
      subjectName: subjects[0]?.name || '',
      teacherName: '',
      room: '',
    });
    setShowAddForm(true);
  }

  function openEdit(slot: TimetableSlot) {
    setEditingSlot(slot);
    setForm({
      day: slot.day,
      startTime: slot.startTime,
      endTime: slot.endTime,
      subjectId: slot.subjectId,
      subjectName: slot.subjectName,
      teacherName: slot.teacherName,
      room: slot.room,
    });
    setShowAddForm(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!classId || (!onAddSlot && !onUpdateSlot)) return;
    setSaving(true);
    try {
      const chosenSub = subjects.find((s) => s.id === form.subjectId);
      const payload = {
        classId,
        day: form.day,
        startTime: form.startTime,
        endTime: form.endTime,
        subjectId: form.subjectId || chosenSub?.id || 'custom',
        subjectName: chosenSub?.name || form.subjectName.trim(),
        teacherName: form.teacherName.trim() || 'Assigned Teacher',
        room: form.room.trim() || 'Main Classroom',
      };
      if (editingSlot && onUpdateSlot) {
        await onUpdateSlot(editingSlot.id, payload);
      } else if (onAddSlot) {
        await onAddSlot(payload);
      }
      setShowAddForm(false);
      setEditingSlot(null);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header + Animated Day Filter Pills */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-extrabold text-white">
            Weekly Timetable {classLabel ? `· ${classLabel}` : ''}
          </h3>
          <p className="text-xs text-[#B6ADD4] mt-0.5">
            Each day is color-coded. Tap any lesson to see full details.
          </p>
        </div>
        {adminEditMode && onAddSlot && classId && (
          <button
            type="button"
            onClick={() => openNew(selectedDay === 'All' ? 'Monday' : selectedDay)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F] transition-colors self-start"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Lesson
          </button>
        )}
      </div>

      {/* Color-Coded Day Selector */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSelectedDay('All')}
          className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all duration-200 ${
            selectedDay === 'All'
              ? 'bg-white text-[#1D0B44] shadow-md'
              : 'bg-[#1D1040] text-[#B6ADD4] border border-[#2F1D63] hover:text-white'
          }`}
        >
          Full Week
        </button>
        {DAYS.map((day) => {
          const style = DAY_STYLE[day];
          const isToday = day === todayName;
          const active = selectedDay === day;
          return (
            <button
              key={day}
              type="button"
              onClick={() => setSelectedDay(day)}
              className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-bold transition-all duration-200 hover:-translate-y-0.5 ${
                active
                  ? style.pillActive
                  : `bg-[#1D1040] text-[#E5E0F7] border ${style.cardBorder} hover:bg-[#271556]`
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${active ? 'bg-current' : style.dot}`} />
              <span>{day}</span>
              {isToday && (
                <span className="text-[10px] font-extrabold uppercase opacity-80">Today</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Day Columns Grid */}
      <div
        className={`grid gap-4 ${
          selectedDay === 'All'
            ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-5'
            : 'grid-cols-1 max-w-2xl'
        }`}
      >
        {visibleDays.map((day) => {
          const style = DAY_STYLE[day];
          const daySlots = slots
            .filter((s) => s.day === day)
            .sort((a, b) => a.startTime.localeCompare(b.startTime));
          const isToday = day === todayName;

          return (
            <section
              key={day}
              className={`animate-timetable-in rounded-2xl border ${style.cardBorder} bg-[#140A2E] overflow-hidden flex flex-col`}
            >
              {/* Colored Day Header */}
              <div
                className={`px-4 py-3 bg-gradient-to-r ${style.headerBg} border-b border-white/10 flex items-center justify-between`}
              >
                <div className="flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full ${style.dot}`} />
                  <h4 className={`text-sm font-extrabold tracking-tight ${style.accentText}`}>
                    {day}
                  </h4>
                </div>
                {isToday ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/15 text-white">
                    Today
                  </span>
                ) : (
                  <span className="text-[11px] font-mono text-[#B6ADD4]">{daySlots.length}</span>
                )}
              </div>

              <div className="p-3 space-y-2.5 flex-1">
                {daySlots.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#8E82B8]">
                    No lessons scheduled.
                    {adminEditMode && onAddSlot && classId && (
                      <button
                        type="button"
                        onClick={() => openNew(day)}
                        className="block mx-auto mt-2 text-[#F5B71A] font-semibold hover:underline"
                      >
                        + Add lesson
                      </button>
                    )}
                  </div>
                ) : (
                  daySlots.map((slot) => (
                    <div
                      key={slot.id}
                      onClick={() => setInspected(slot)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') setInspected(slot);
                      }}
                      className={`group p-3 rounded-xl bg-[#1D1040] border border-[#2F1D63] cursor-pointer transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg ${style.slotHover}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`inline-flex items-center gap-1 text-[11px] font-mono font-semibold ${style.accentText}`}>
                          <Clock className="w-3 h-3" />
                          {slot.startTime} – {slot.endTime}
                        </span>
                        {adminEditMode && (
                          <div
                            className="flex items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => openEdit(slot)}
                              aria-label="Edit lesson"
                              className="p-1 rounded-md text-[#F5B71A] hover:bg-white/10"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            {onDeleteSlot && (
                              <button
                                type="button"
                                onClick={() => onDeleteSlot(slot.id)}
                                aria-label="Remove lesson"
                                className="p-1 rounded-md text-[#FCA5A5] hover:bg-[#EF4444]/20"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                      <p className="text-sm font-bold text-white mt-1.5 leading-snug">
                        {slot.subjectName}
                      </p>
                      <p className="text-[11px] text-[#B6ADD4] mt-1 truncate">
                        {slot.room || 'Classroom'}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </section>
          );
        })}
      </div>

      {/* Interactive Slot Detail Modal */}
      {inspected && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setInspected(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`animate-timetable-in max-w-sm w-full rounded-3xl bg-[#1D1040] border ${DAY_STYLE[inspected.day].cardBorder} p-6 shadow-2xl`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className={`inline-flex items-center gap-2 text-xs font-bold ${DAY_STYLE[inspected.day].accentText}`}>
                <span className={`w-2.5 h-2.5 rounded-full ${DAY_STYLE[inspected.day].dot}`} />
                {inspected.day}
              </span>
              <button
                type="button"
                onClick={() => setInspected(null)}
                className="p-1 rounded-full text-[#B6ADD4] hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <h4 className="text-xl font-extrabold text-white mt-3">{inspected.subjectName}</h4>
            <div className="mt-4 space-y-2.5 text-sm text-[#E5E0F7]">
              <p className="flex items-center gap-2.5">
                <Clock className="w-4 h-4 text-[#F5B71A]" />
                <span className="font-mono">{inspected.startTime} – {inspected.endTime}</span>
              </p>
              <p className="flex items-center gap-2.5">
                <User className="w-4 h-4 text-[#F5B71A]" />
                <span>{inspected.teacherName || 'Assigned Teacher'}</span>
              </p>
              <p className="flex items-center gap-2.5">
                <MapPin className="w-4 h-4 text-[#F5B71A]" />
                <span>{inspected.room || 'Main Classroom'}</span>
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Admin Add/Edit Timetable Slot Modal */}
      {showAddForm && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowAddForm(false)}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="max-w-md w-full rounded-3xl bg-[#1D1040] border border-[#2F1D63] p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-lg font-bold text-white">
                {editingSlot ? 'Edit Timetable Lesson' : 'Add Timetable Lesson'}
              </h4>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="p-1 text-[#B6ADD4] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">Day</label>
                <select
                  value={form.day}
                  onChange={(e) => setForm({ ...form, day: e.target.value as DayOfWeek })}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                >
                  {DAYS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">Start Time</label>
                <input
                  required
                  type="time"
                  value={form.startTime}
                  onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">End Time</label>
                <input
                  required
                  type="time"
                  value={form.endTime}
                  onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">Subject</label>
                {subjects.length > 0 ? (
                  <select
                    value={form.subjectId}
                    onChange={(e) => {
                      const sub = subjects.find((s) => s.id === e.target.value);
                      setForm({ ...form, subjectId: e.target.value, subjectName: sub?.name || '' });
                    }}
                    className="w-full px-3 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                  >
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    required
                    value={form.subjectName}
                    onChange={(e) => setForm({ ...form, subjectName: e.target.value })}
                    placeholder="e.g. Mathematics"
                    className="w-full px-3 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                  />
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">Teacher Name</label>
                <input
                  value={form.teacherName}
                  onChange={(e) => setForm({ ...form, teacherName: e.target.value })}
                  placeholder="Optional"
                  className="w-full px-3 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#B6ADD4] mb-1">Room</label>
                <input
                  value={form.room}
                  onChange={(e) => setForm({ ...form, room: e.target.value })}
                  placeholder="e.g. Room 203"
                  className="w-full px-3 py-2 text-sm rounded-xl bg-[#0D0620] border border-[#2F1D63] text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-4 py-2 rounded-full text-xs font-semibold text-[#B6ADD4] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 rounded-full bg-[#F5B71A] text-[#1D0B44] text-xs font-bold hover:bg-[#F8C42F] disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Lesson'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
