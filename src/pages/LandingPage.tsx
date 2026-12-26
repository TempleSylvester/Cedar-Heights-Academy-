import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  Calendar,
  CheckCircle2,
  Clock,
  GraduationCap,
  MapPin,
  Menu,
  Phone,
  Mail,
  Users,
  X,
  Sparkles,
  Quote,
} from 'lucide-react';
import { SchoolCrest } from '../components/SchoolCrest';
import { Avatar } from '../components/Avatar';
import { ContactDropdown } from '../components/ContactDropdown';
import { SCHOOL_IMAGES } from '../lib/images';
import { apiRequest, formatNigerianDate, todayIsoDate } from '../lib/api';
import {
  DEFAULT_SCHOOL_SETTINGS,
  fetchPublicAnnouncements,
  fetchPublicEvents,
  subscribeSchoolSettings,
  submitAdmissionEnquiry,
} from '../lib/firestore';
import type {
  Announcement,
  CalendarEvent,
  SchoolSection,
  SchoolSettings,
  UserRole,
} from '../types/school';

interface LandingPageProps {
  onOpenLogin: (role: UserRole) => void;
}

const SECTION_CARDS: Array<{
  section: SchoolSection;
  title: string;
  ages: string;
  classes: string;
  summary: string;
  image: string;
}> = [
  {
    section: 'Nursery',
    title: 'Early Years & Nursery',
    ages: 'Ages 2 – 5',
    classes: 'Nursery 1 & Nursery 2',
    summary:
      'Phonics, early numbers, music, and warm daily care in joyful classrooms built for young learners.',
    image: SCHOOL_IMAGES.primaryClassroom,
  },
  {
    section: 'Primary',
    title: 'Primary School',
    ages: 'Ages 5 – 11',
    classes: 'Primary 1 – Primary 6',
    summary:
      'Strong foundations across Mathematics, English, Science, Digital Literacy, and Civic Values with clear family updates.',
    image: SCHOOL_IMAGES.libraryHub,
  },
  {
    section: 'Secondary',
    title: 'Junior & Senior Secondary',
    ages: 'Ages 11 – 17',
    classes: 'JSS 1 – JSS 3 · SS 1 – SS 3',
    summary:
      'Modern laboratories, guided study habits, leadership, and thorough preparation for national examinations.',
    image: SCHOOL_IMAGES.scienceLab,
  },
];

export function LandingPage({ onOpenLogin }: LandingPageProps) {
  const [settings, setSettings] = useState<SchoolSettings>(DEFAULT_SCHOOL_SETTINGS);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [sectionFilter, setSectionFilter] = useState<'All' | SchoolSection>('All');
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterDone, setNewsletterDone] = useState(false);

  // Admissions enquiry form state + bot honeypot
  const [form, setForm] = useState({
    childName: '',
    dateOfBirth: '2018-05-15',
    gender: 'Female' as 'Female' | 'Male',
    desiredSection: 'Primary' as SchoolSection,
    desiredClass: 'Primary 1',
    parentName: '',
    parentEmail: '',
    parentPhone: '',
    previousSchool: '',
    notes: '',
    website: '', // hidden honeypot against bots
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitMessage, setSubmitMessage] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeSchoolSettings(setSettings);
    fetchPublicAnnouncements().then(setAnnouncements).catch(() => {});
    fetchPublicEvents().then(setEvents).catch(() => {});
    return unsub;
  }, []);

  const visibleSections =
    sectionFilter === 'All'
      ? SECTION_CARDS
      : SECTION_CARDS.filter((c) => c.section === sectionFilter);

  async function handleAdmissionSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setSubmitError(null);
    setSubmitMessage(null);
    try {
      // Bot honeypot and flood check
      await apiRequest('/api/public/admissions-guard', {
        method: 'POST',
        body: JSON.stringify({ website: form.website }),
      });

      const refCode = `ADM-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
      await submitAdmissionEnquiry({
        referenceCode: refCode,
        childName: form.childName.trim(),
        dateOfBirth: form.dateOfBirth,
        gender: form.gender,
        desiredSection: form.desiredSection,
        desiredClass: form.desiredClass.trim(),
        parentName: form.parentName.trim(),
        parentEmail: form.parentEmail.trim().toLowerCase(),
        parentPhone: form.parentPhone.trim(),
        previousSchool: form.previousSchool.trim(),
        notes: form.notes.trim(),
        submittedAt: todayIsoDate(),
        status: 'pending',
      });

      setSubmitMessage(
        `Thank you! Your admissions enquiry has been received (Reference: ${refCode}). Our admissions office will review it shortly.`,
      );
      setForm({
        childName: '',
        dateOfBirth: '2018-05-15',
        gender: 'Female',
        desiredSection: 'Primary',
        desiredClass: 'Primary 1',
        parentName: '',
        parentEmail: '',
        parentPhone: '',
        previousSchool: '',
        notes: '',
        website: '',
      });
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to send your enquiry right now. Please try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0D0620] text-[#F5F2FF] flex flex-col overflow-x-clip">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 bg-[#0D0620]/85 backdrop-blur-md border-b border-[#2F1D63]/70">
        <div className="max-w-[1240px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          <a href="#top" className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <SchoolCrest light size={28} />
            <span className="text-base sm:text-lg font-bold tracking-tight text-white">
              {settings.name}
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-semibold text-[#B6ADD4]">
            <a href="#portals" className="hover:text-[#F5B71A] transition-colors whitespace-nowrap">
              Portals
            </a>
            <a href="#programs" className="hover:text-[#F5B71A] transition-colors whitespace-nowrap">
              Programs
            </a>
            <a href="#facilities" className="hover:text-[#F5B71A] transition-colors whitespace-nowrap">
              Facilities
            </a>
            <a href="#news" className="hover:text-[#F5B71A] transition-colors whitespace-nowrap">
              News
            </a>
            <a href="#admissions" className="hover:text-[#F5B71A] transition-colors whitespace-nowrap">
              Admissions
            </a>
            <a href="#contact" className="hover:text-[#F5B71A] transition-colors whitespace-nowrap">
              Contact
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <a
              href="#admissions"
              className="hidden sm:inline-flex items-center gap-2 px-5 py-2 text-xs font-bold text-[#1D0B44] bg-[#F5B71A] rounded-full hover:bg-[#F8C42F] transition-colors whitespace-nowrap"
            >
              Enroll Now
            </a>
            <button
              onClick={() => setMobileMenu(!mobileMenu)}
              className="md:hidden p-2 text-white hover:bg-[#1D1040] rounded-lg"
              aria-label="Toggle navigation"
            >
              {mobileMenu ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenu && (
          <div className="md:hidden bg-[#140A2E] border-t border-[#2F1D63] px-5 py-4 space-y-3 text-sm font-semibold text-white">
            {['Portals', 'Programs', 'Facilities', 'News', 'Admissions', 'Contact'].map((item) => (
              <a
                key={item}
                href={`#${item.toLowerCase()}`}
                onClick={() => setMobileMenu(false)}
                className="block py-1.5 text-[#E5E0F7] hover:text-[#F5B71A]"
              >
                {item}
              </a>
            ))}
            <a
              href="#admissions"
              onClick={() => setMobileMenu(false)}
              className="inline-flex items-center justify-center w-full mt-2 px-4 py-2.5 text-sm font-bold text-[#1D0B44] bg-[#F5B71A] rounded-full"
            >
              Enroll Now
            </a>
          </div>
        )}
      </header>

      {/* HERO — Full-bleed campus image blended with royal purple into solid dark lower section */}
      <section
        id="top"
        className="relative min-h-[540px] sm:min-h-[600px] lg:min-h-[660px] flex items-center overflow-hidden bg-[#1D0B44]"
      >
        {/* Full-bleed background photograph */}
        <img
          src={SCHOOL_IMAGES.heroCampus}
          alt="Cedar Heights Academy students walking across the sunlit courtyard"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-45"
        />
        {/* Brand purple tint blend */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-br from-[#28115B]/85 via-[#4B1FA6]/55 to-[#140A2E]/90"
        />
        {/* Smooth fade into solid dark lower section */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-[#140A2E] via-[#140A2E]/85 to-transparent"
        />

        <div className="relative z-10 max-w-[1240px] w-full mx-auto px-5 sm:px-8 py-20 lg:py-28">
          <div className="max-w-2xl">
            <p className="text-xs sm:text-sm font-bold text-[#F5B71A] tracking-wide mb-4">
              {settings.city}, Nigeria · {settings.motto}
            </p>
            <h1
              className="font-extrabold tracking-tight text-white leading-[1.06]"
              style={{ fontSize: 'clamp(2.6rem, 5.2vw, 4.5rem)', textWrap: 'balance' }}
            >
              BRIGHT MINDS.{' '}
              <span className="text-[#C4B5FD]">BOLD</span>{' '}
              <span className="text-[#F5B71A]">FUTURE!</span>
            </h1>
            <p className="mt-5 text-base sm:text-lg text-[#E5E0F7] leading-relaxed max-w-xl">
              {settings.tagline}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <a
                href="#admissions"
                className="inline-flex items-center gap-2 px-7 py-3 text-sm font-bold bg-[#F5B71A] text-[#1D0B44] rounded-full hover:bg-[#F8C42F] transition-colors shadow-lg shadow-[#F5B71A]/20"
              >
                Start Admissions Enquiry
                <ArrowRight className="w-4 h-4" />
              </a>
              <a
                href="#programs"
                className="inline-flex items-center gap-2 px-7 py-3 text-sm font-bold text-white border border-white/30 bg-white/10 backdrop-blur-xs rounded-full hover:bg-white/20 transition-colors"
              >
                View Our School
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 01 — Deep Dark Purple Band (3 Portal Cards left + 01 intro right — NO "Explore Programs" button here!) */}
      <section id="portals" className="bg-[#140A2E] text-white py-16 lg:py-24 border-t border-[#2F1D63]/50">
        <div className="max-w-[1240px] mx-auto px-5 sm:px-8 grid lg:grid-cols-12 gap-10 lg:gap-12 items-center">
          {/* Three prominent portal cards — Admin remains discreetly in footer */}
          <div className="lg:col-span-8 grid sm:grid-cols-3 gap-5">
            {/* Student Portal */}
            <div className="brand-hero-gradient rounded-3xl p-6 flex flex-col justify-between border border-white/15 shadow-xl shadow-[#5E2FD6]/20 hover:-translate-y-1 transition-transform">
              <div>
                <div className="w-12 h-12 rounded-2xl bg-white text-[#5E2FD6] flex items-center justify-center mb-5">
                  <GraduationCap className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-bold text-white">Student Portal</h3>
                <p className="text-xs text-white/85 mt-2 leading-relaxed">
                  Check your daily timetable, subjects, physical assignment ticks, notices, digital ID card, and end-of-term reports.
                </p>
              </div>
              <button
                onClick={() => onOpenLogin('student')}
                className="mt-6 w-full py-2.5 text-xs font-bold bg-[#F5B71A] text-[#1D0B44] rounded-full hover:bg-[#F8C42F] transition-colors inline-flex items-center justify-center gap-1.5"
              >
                Student Sign In <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Staff Portal */}
            <div className="bg-[#1D1040] rounded-3xl p-6 flex flex-col justify-between border border-[#2F1D63] hover:border-[#F5B71A]/70 hover:-translate-y-1 transition-all">
              <div>
                <div className="w-12 h-12 rounded-2xl bg-[#5E2FD6]/25 text-[#F5B71A] flex items-center justify-center mb-5">
                  <Briefcase className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-bold text-white">Staff Portal</h3>
                <p className="text-xs text-[#B6ADD4] mt-2 leading-relaxed">
                  Take attendance, mark daily assignments, upload results for approval, share notices, and view your class history.
                </p>
              </div>
              <button
                onClick={() => onOpenLogin('teacher')}
                className="mt-6 w-full py-2.5 text-xs font-bold bg-white text-[#1D0B44] rounded-full hover:bg-[#EDE9FE] transition-colors inline-flex items-center justify-center gap-1.5"
              >
                Staff Sign In <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Parent Portal */}
            <div className="bg-[#1D1040] rounded-3xl p-6 flex flex-col justify-between border border-[#2F1D63] hover:border-[#F5B71A]/70 hover:-translate-y-1 transition-all">
              <div>
                <div className="w-12 h-12 rounded-2xl bg-[#5E2FD6]/25 text-[#F5B71A] flex items-center justify-center mb-5">
                  <Users className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-bold text-white">Parent Portal</h3>
                <p className="text-xs text-[#B6ADD4] mt-2 leading-relaxed">
                  Follow your child&apos;s timetable, daily assignments, teacher contact details, report cards, past terms, and fee receipts.
                </p>
              </div>
              <button
                onClick={() => onOpenLogin('parent')}
                className="mt-6 w-full py-2.5 text-xs font-bold bg-white text-[#1D0B44] rounded-full hover:bg-[#EDE9FE] transition-colors inline-flex items-center justify-center gap-1.5"
              >
                Parent Sign In <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Right Editorial Index 01 */}
          <div className="lg:col-span-4">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-full border border-[#F5B71A]/40 font-mono text-xs font-bold text-[#F5B71A]">
              01
            </span>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-white mt-4 leading-tight">
              OUR PORTALS
            </h2>
            <p className="text-sm text-[#B6ADD4] mt-3 leading-relaxed">
              Students, parents, and teachers each have their own private space for daily learning, updates, and school records.
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 02 — School Sections & Programs (Explore Programs button moved here!) */}
      <section id="programs" className="bg-[#0D0620] text-white py-16 lg:py-24 border-t border-[#2F1D63]/50">
        <div className="max-w-[1240px] mx-auto px-5 sm:px-8 grid lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-3 lg:sticky lg:top-24">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-full border border-[#F5B71A]/40 font-mono text-xs font-bold text-[#F5B71A]">
              02
            </span>
            <h2 className="text-3xl font-extrabold text-white mt-4 leading-tight">
              OUR<br />PROGRAMS
            </h2>
            <p className="text-sm text-[#B6ADD4] mt-3 leading-relaxed">
              A complete learning pathway from Early Years through Senior Secondary, built to help every child grow with confidence.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              {(['All', 'Nursery', 'Primary', 'Secondary'] as const).map((tab) => (
                <button
                  key={tab}
                  onClick={() => setSectionFilter(tab)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-full transition-colors ${
                    sectionFilter === tab
                      ? 'bg-[#F5B71A] text-[#1D0B44]'
                      : 'bg-[#1D1040] text-[#B6ADD4] border border-[#2F1D63] hover:text-white'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
            <a
              href="#facilities"
              className="mt-6 inline-flex items-center gap-2 px-6 py-2.5 text-xs font-bold bg-[#F5B71A] text-[#1D0B44] rounded-full hover:bg-[#F8C42F] transition-colors"
            >
              Explore Programs
              <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="lg:col-span-9 grid sm:grid-cols-2 xl:grid-cols-3 gap-5">
            {visibleSections.map((sec) => (
              <article
                key={sec.section}
                className="bg-[#1D1040] border border-[#2F1D63] rounded-3xl overflow-hidden flex flex-col justify-between shadow-xl hover:border-[#7C4DFF]/70 transition-colors"
              >
                <div>
                  <div className="aspect-[4/3] overflow-hidden bg-[#140A2E]">
                    <img
                      src={sec.image}
                      alt={sec.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-5">
                    <p className="text-[11px] font-semibold text-[#F5B71A]">
                      {sec.ages} · {sec.classes}
                    </p>
                    <h3 className="text-base font-bold text-white mt-1">{sec.title}</h3>
                    <p className="text-xs text-[#B6ADD4] mt-2 leading-relaxed">{sec.summary}</p>
                  </div>
                </div>
                <div className="px-5 pb-5 flex items-center justify-between">
                  <span className="text-[11px] text-[#8E82B8] font-medium">{settings.city} Campus</span>
                  <a
                    href="#admissions"
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-bold bg-[#5E2FD6] text-white rounded-full hover:bg-[#7C4DFF] transition-colors"
                  >
                    Enquire <ArrowRight className="w-3 h-3" />
                  </a>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION 03 — Impact Banner + Overlapping Dark Showcase Card */}
      <section id="facilities" className="bg-[#140A2E] py-16 lg:py-24 border-t border-[#2F1D63]/50">
        <div className="max-w-[1160px] mx-auto px-5 sm:px-8">
          <div className="brand-hero-gradient rounded-3xl px-6 sm:px-12 pt-12 pb-28 sm:pb-32 text-white relative">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div>
                <span className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-white/30 font-mono text-xs font-bold text-[#F5B71A]">
                  03
                </span>
                <h2 className="text-3xl sm:text-4xl font-extrabold text-white mt-3 leading-tight max-w-2xl">
                  ONE CONNECTED SCHOOL FROM FIRST DAY TO GRADUATION
                </h2>
                <p className="text-sm text-white/85 mt-2">
                  Nursery, Primary &amp; Secondary · Safe Campus · Clear Family Communication
                </p>
              </div>
              <a
                href="#admissions"
                className="self-start md:self-auto px-5 py-2.5 text-xs font-bold bg-[#F5B71A] text-[#1D0B44] rounded-full hover:bg-[#F8C42F] whitespace-nowrap"
              >
                Start Application
              </a>
            </div>
          </div>

          <div className="-mt-20 relative z-10 max-w-4xl mx-auto bg-[#1D1040] rounded-3xl border border-[#2F1D63] shadow-2xl overflow-hidden grid md:grid-cols-12">
            <div className="md:col-span-6 bg-[#0D0620]">
              <img
                src={SCHOOL_IMAGES.scienceLab}
                alt="Students learning in the science laboratory"
                referrerPolicy="no-referrer"
                className="w-full h-full min-h-[260px] object-cover"
              />
            </div>
            <div className="md:col-span-5 p-7 flex flex-col justify-center">
              <p className="text-xs font-bold text-[#F5B71A]">Learning Spaces &amp; Care</p>
              <h3 className="text-2xl font-extrabold text-white mt-1">
                Built for Real School Days
              </h3>
              <p className="text-xs text-[#B6ADD4] mt-2 leading-relaxed">{settings.mission}</p>
              <ul className="mt-4 space-y-2.5 text-xs text-[#F5F2FF]">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#2DD487] shrink-0" />
                  Equipped Science &amp; Computer Rooms
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#2DD487] shrink-0" />
                  One Permanent Student ID &amp; Full History
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#2DD487] shrink-0" />
                  Clear Daily Assignment &amp; Notice Updates
                </li>
              </ul>
              <a
                href="#admissions"
                className="mt-5 inline-flex items-center gap-1.5 text-xs font-bold text-[#F5B71A] hover:text-[#F8C42F]"
              >
                Send an Admissions Enquiry <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>
            <div className="hidden md:flex md:col-span-1 bg-[#F5B71A] text-[#1D0B44] items-center justify-center">
              <span className="text-[11px] font-extrabold tracking-widest uppercase [writing-mode:vertical-rl] rotate-180">
                CEDAR HEIGHTS · {settings.city.toUpperCase()}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* TESTIMONIAL STRIP — Berry Magenta accent band */}
      <section className="bg-[#BE185D] text-white py-12">
        <div className="max-w-[1160px] mx-auto px-5 sm:px-8 flex flex-col md:flex-row items-center gap-6 md:gap-10">
          <div className="flex items-center gap-4 shrink-0">
            <Avatar name="Parent Community" src={SCHOOL_IMAGES.adultPortrait} size="xl" />
            <div>
              <p className="text-lg font-extrabold leading-tight">
                What Parents
                <br />
                Say About Us
              </p>
              <p className="text-xs text-white/85 mt-1">Our School Family</p>
            </div>
          </div>
          <div className="flex-1 md:border-l md:border-white/30 md:pl-8">
            <Quote className="w-6 h-6 text-[#F5B71A] mb-2" />
            <p className="text-sm sm:text-base text-white leading-relaxed">
              &ldquo;Checking our children&apos;s timetable, seeing right away when class assignments are completed, and keeping every term&apos;s report card and receipt in one safe place gives our family real peace of mind.&rdquo;
            </p>
            <p className="text-xs font-bold text-[#FEF08A] mt-3">
              Parent Community · Cedar Heights Academy
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 04 — Latest News & Events (Live from Firestore) */}
      <section id="news" className="bg-[#0D0620] text-white py-16 lg:py-20 border-t border-[#2F1D63]/50">
        <div className="max-w-[1240px] mx-auto px-5 sm:px-8">
          <div className="flex items-center gap-3 mb-8">
            <span className="inline-flex items-center justify-center w-10 h-10 rounded-full border border-[#F5B71A]/40 font-mono text-xs font-bold text-[#F5B71A]">
              04
            </span>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-white">NEWS &amp; EVENTS</h2>
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            {announcements.length > 0 ? (
              announcements.slice(0, 2).map((ann, idx) => (
                <article
                  key={ann.id}
                  className="relative rounded-3xl overflow-hidden min-h-[280px] border border-[#2F1D63] flex flex-col justify-end"
                >
                  <img
                    src={idx === 0 ? SCHOOL_IMAGES.libraryHub : SCHOOL_IMAGES.primaryClassroom}
                    alt={ann.title}
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0D0620] via-[#1D0B44]/70 to-transparent" />
                  <div className="relative p-6 sm:p-7">
                    <p className="text-xs font-semibold text-[#F5B71A] flex items-center gap-2">
                      {ann.category === 'Urgent' && (
                        <span className="w-2 h-2 rounded-full bg-[#EF4444] badge-pulse" />
                      )}
                      {formatNigerianDate(ann.date)} · {ann.category}
                    </p>
                    <h3 className="text-xl font-bold text-white mt-1.5">{ann.title}</h3>
                    <p className="text-xs sm:text-sm text-[#E5E0F7] mt-2 line-clamp-2">{ann.body}</p>
                  </div>
                </article>
              ))
            ) : (
              <>
                <article className="relative rounded-3xl overflow-hidden min-h-[260px] border border-[#2F1D63] flex flex-col justify-end">
                  <img
                    src={SCHOOL_IMAGES.libraryHub}
                    alt="Library and computer hub"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0D0620] via-[#1D0B44]/70 to-transparent" />
                  <div className="relative p-6 sm:p-7">
                    <p className="text-xs font-semibold text-[#F5B71A]">School Update</p>
                    <h3 className="text-xl font-bold text-white mt-1.5">
                      Welcome to Cedar Heights Academy
                    </h3>
                    <p className="text-xs sm:text-sm text-[#E5E0F7] mt-2">
                      New announcements posted by teachers and school leadership appear right here and inside every portal.
                    </p>
                  </div>
                </article>
                <article className="relative rounded-3xl overflow-hidden min-h-[260px] border border-[#2F1D63] flex flex-col justify-end">
                  <img
                    src={SCHOOL_IMAGES.primaryClassroom}
                    alt="Primary school classroom"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0D0620] via-[#1D0B44]/70 to-transparent" />
                  <div className="relative p-6 sm:p-7">
                    <p className="text-xs font-semibold text-[#F5B71A]">Admissions</p>
                    <h3 className="text-xl font-bold text-white mt-1.5">
                      Admissions Enquiries Now Open
                    </h3>
                    <p className="text-xs sm:text-sm text-[#E5E0F7] mt-2">
                      Submit your child&apos;s enquiry below and our admissions team will reach out to schedule a school visit.
                    </p>
                  </div>
                </article>
              </>
            )}
          </div>

          {events.length > 0 && (
            <div className="mt-8 grid sm:grid-cols-3 gap-4">
              {events.slice(0, 3).map((evt) => (
                <div
                  key={evt.id}
                  className="bg-[#1D1040] border border-[#2F1D63] rounded-2xl p-5 flex items-start gap-3.5"
                >
                  <Calendar className="w-5 h-5 text-[#F5B71A] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-mono text-[#F5B71A]">
                      {formatNigerianDate(evt.date)} · {evt.time}
                    </p>
                    <h4 className="text-sm font-bold text-white mt-1">{evt.title}</h4>
                    <p className="text-xs text-[#B6ADD4] mt-1">{evt.location}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ADMISSIONS ENQUIRY FORM */}
      <section id="admissions" className="bg-[#140A2E] py-16 lg:py-20 border-t border-[#2F1D63]/50">
        <div className="max-w-[1240px] mx-auto px-5 sm:px-8 grid lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5">
            <p className="text-xs font-bold text-[#F5B71A]">New Families</p>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-white mt-2 leading-tight">
              Admissions Enquiry
            </h2>
            <p className="text-sm text-[#B6ADD4] mt-3 leading-relaxed">
              Send us your child&apos;s details and our admissions team will contact you to arrange a visit and guide you through enrollment.
            </p>
            <ol className="mt-6 space-y-4">
              {[
                { step: '01', title: 'Send Enquiry', desc: 'Share your child’s details and preferred class.' },
                { step: '02', title: 'School Review', desc: 'Our admissions team reviews your enquiry.' },
                { step: '03', title: 'Campus Visit', desc: 'Tour the school and meet our teachers.' },
                { step: '04', title: 'Welcome & Student ID', desc: 'Approved students receive their permanent ID.' },
              ].map((s) => (
                <li key={s.step} className="flex gap-3">
                  <span className="font-mono text-xs font-bold text-[#F5B71A] mt-0.5">{s.step}.</span>
                  <div>
                    <p className="text-sm font-bold text-white">{s.title}</p>
                    <p className="text-xs text-[#B6ADD4]">{s.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="lg:col-span-7 bg-[#1D1040] border border-[#2F1D63] rounded-3xl p-6 sm:p-8 shadow-xl">
            <h3 className="text-lg font-bold text-white">Enquire About Enrollment</h3>
            {submitMessage && (
              <div className="mt-4 p-4 bg-[#2DD487]/15 border border-[#2DD487]/40 rounded-xl flex items-start gap-2.5 text-sm text-[#86EFAC]">
                <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{submitMessage}</span>
              </div>
            )}
            {submitError && (
              <div className="mt-4 p-3.5 bg-[#EF4444]/15 border border-[#EF4444]/40 rounded-xl text-sm text-[#FECACA]">
                {submitError}
              </div>
            )}

            <form onSubmit={handleAdmissionSubmit} className="mt-5 grid sm:grid-cols-2 gap-4">
              {/* Hidden bot trap */}
              <input
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
                className="hidden"
                aria-hidden="true"
              />
              <div>
                <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">Child&apos;s Full Name *</label>
                <input
                  required
                  maxLength={120}
                  value={form.childName}
                  onChange={(e) => setForm({ ...form, childName: e.target.value })}
                  placeholder="Enter child's full name"
                  className="w-full px-3.5 py-2 text-sm bg-[#0D0620] border border-[#2F1D63] rounded-xl text-white placeholder:text-[#7E72A8] focus:border-[#F5B71A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">Date of Birth *</label>
                <input
                  required
                  type="date"
                  value={form.dateOfBirth}
                  onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm bg-[#0D0620] border border-[#2F1D63] rounded-xl text-white focus:border-[#F5B71A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">School Section *</label>
                <select
                  value={form.desiredSection}
                  onChange={(e) => {
                    const sec = e.target.value as SchoolSection;
                    setForm({
                      ...form,
                      desiredSection: sec,
                      desiredClass: sec === 'Nursery' ? 'Nursery 1' : sec === 'Primary' ? 'Primary 1' : 'JSS 1',
                    });
                  }}
                  className="w-full px-3.5 py-2 text-sm bg-[#0D0620] border border-[#2F1D63] rounded-xl text-white focus:border-[#F5B71A]"
                >
                  <option value="Nursery">Nursery</option>
                  <option value="Primary">Primary</option>
                  <option value="Secondary">Secondary</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">Desired Class *</label>
                <input
                  required
                  maxLength={60}
                  value={form.desiredClass}
                  onChange={(e) => setForm({ ...form, desiredClass: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm bg-[#0D0620] border border-[#2F1D63] rounded-xl text-white focus:border-[#F5B71A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">Parent / Guardian Name *</label>
                <input
                  required
                  maxLength={120}
                  value={form.parentName}
                  onChange={(e) => setForm({ ...form, parentName: e.target.value })}
                  placeholder="Enter parent or guardian name"
                  className="w-full px-3.5 py-2 text-sm bg-[#0D0620] border border-[#2F1D63] rounded-xl text-white placeholder:text-[#7E72A8] focus:border-[#F5B71A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">Parent Email *</label>
                <input
                  required
                  type="email"
                  maxLength={160}
                  value={form.parentEmail}
                  onChange={(e) => setForm({ ...form, parentEmail: e.target.value })}
                  placeholder="parent@email.com"
                  className="w-full px-3.5 py-2 text-sm bg-[#0D0620] border border-[#2F1D63] rounded-xl text-white placeholder:text-[#7E72A8] focus:border-[#F5B71A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">Phone Number *</label>
                <input
                  required
                  maxLength={40}
                  value={form.parentPhone}
                  onChange={(e) => setForm({ ...form, parentPhone: e.target.value })}
                  placeholder="+234 800 000 0000"
                  className="w-full px-3.5 py-2 text-sm bg-[#0D0620] border border-[#2F1D63] rounded-xl text-white placeholder:text-[#7E72A8] focus:border-[#F5B71A]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">Previous School (Optional)</label>
                <input
                  maxLength={120}
                  value={form.previousSchool}
                  onChange={(e) => setForm({ ...form, previousSchool: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm bg-[#0D0620] border border-[#2F1D63] rounded-xl text-white focus:border-[#F5B71A]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#E5E0F7] mb-1">Notes</label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Preferred visit day or questions for the admissions team..."
                  className="w-full px-3.5 py-2 text-sm bg-[#0D0620] border border-[#2F1D63] rounded-xl text-white placeholder:text-[#7E72A8] focus:border-[#F5B71A]"
                />
              </div>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-bold bg-[#F5B71A] text-[#1D0B44] rounded-full hover:bg-[#F8C42F] disabled:opacity-60 transition-colors"
                >
                  <BookOpen className="w-4 h-4" />
                  {submitting ? 'Sending...' : 'Send Admissions Enquiry'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </section>

      {/* DEDICATED CONTACT SECTION */}
      <section id="contact" className="bg-[#0D0620] py-16 lg:py-20 border-t border-[#2F1D63]/60">
        <div className="max-w-[1240px] mx-auto px-5 sm:px-8 grid lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5">
            <p className="text-xs font-bold text-[#F5B71A]">Direct Contact</p>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-white mt-2 leading-tight">
              Reach Our School Team
            </h2>
            <p className="text-sm text-[#B6ADD4] mt-3 leading-relaxed">
              Have a quick question about fees, school tours, transport, or term dates? Open the Contact menu to message us directly on WhatsApp or use any active school channel.
            </p>
            <div className="mt-6 bg-[#140A2E] border border-[#2F1D63] rounded-2xl p-4 space-y-2.5 text-xs text-[#E5E0F7]">
              <p className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#F5B71A] shrink-0 mt-0.5" />
                <span>
                  {settings.address}, {settings.city}, {settings.state}
                </span>
              </p>
              <p className="flex items-center gap-2.5 text-[#B6ADD4]">
                <Clock className="w-4 h-4 text-[#F5B71A] shrink-0" />
                <span>School Office: Monday – Friday, 7:30 AM – 4:00 PM</span>
              </p>
            </div>
          </div>

          <div className="lg:col-span-7">
            <ContactDropdown
              whatsappUrl={settings.whatsappUrl}
              tiktokUrl={settings.tiktokUrl}
              instagramUrl={settings.instagramUrl}
              phone={settings.phone}
              email={settings.email}
              schoolName={settings.name}
            />
          </div>
        </div>
      </section>

      {/* BOLD CLOSING CTA */}
      <section className="bg-gradient-to-b from-[#1D0B44] to-[#0D0620] text-white py-16 text-center px-5 border-t border-[#2F1D63]/50">
        <div className="max-w-2xl mx-auto">
          <Sparkles className="w-6 h-6 text-[#F5B71A] mx-auto mb-3" />
          <h2 className="text-3xl sm:text-4xl font-extrabold leading-tight">
            STAY CONNECTED WITH <span className="text-[#F5B71A]">{settings.name.toUpperCase()}</span>
          </h2>
          <p className="text-sm text-[#B6ADD4] mt-3">
            Enter your email to receive term dates and school news updates.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (newsletterEmail.includes('@')) {
                setNewsletterDone(true);
                setNewsletterEmail('');
              }
            }}
            className="mt-7 bg-[#1D1040] border border-[#2F1D63] rounded-full p-1.5 pl-5 flex items-center gap-2 max-w-md mx-auto"
          >
            <input
              type="email"
              required
              value={newsletterEmail}
              onChange={(e) => setNewsletterEmail(e.target.value)}
              placeholder="Enter parent email"
              className="flex-1 text-sm text-white placeholder:text-[#8E82B8] bg-transparent focus:outline-none min-w-0"
            />
            <button
              type="submit"
              className="px-5 py-2 text-xs font-bold bg-[#F5B71A] text-[#1D0B44] rounded-full hover:bg-[#F8C42F] whitespace-nowrap"
            >
              Subscribe
            </button>
          </form>
          {newsletterDone && (
            <p className="mt-3 text-xs text-[#2DD487]">Thank you! We will keep you updated.</p>
          )}
        </div>
      </section>

      {/* FOOTER with discreet Admin Login link */}
      <footer className="bg-[#0D0620] text-white border-t border-[#2F1D63]/70">
        <div className="max-w-[1240px] mx-auto px-5 sm:px-8 py-12 grid grid-cols-1 md:grid-cols-12 gap-8 text-xs">
          <div className="md:col-span-5">
            <div className="flex items-center gap-2.5">
              <SchoolCrest light size={28} />
              <span className="text-base font-bold">{settings.name}</span>
            </div>
            <p className="text-[#B6ADD4] mt-3 max-w-sm leading-relaxed">
              {settings.motto} · Helping students, parents, teachers, and school leaders work together every day.
            </p>
            <div className="mt-4 space-y-1.5 text-[#E5E0F7]">
              <p className="flex items-center gap-2">
                <MapPin className="w-3.5 h-3.5 text-[#F5B71A]" /> {settings.address}, {settings.city}
              </p>
              <p className="flex items-center gap-2">
                <Phone className="w-3.5 h-3.5 text-[#F5B71A]" /> {settings.phone}
              </p>
              <p className="flex items-center gap-2">
                <Mail className="w-3.5 h-3.5 text-[#F5B71A]" /> {settings.email}
              </p>
            </div>
          </div>

          <div className="md:col-span-3 space-y-2">
            <p className="font-bold text-[#F5B71A] mb-2">Explore</p>
            <a href="#programs" className="block text-[#B6ADD4] hover:text-white">
              Nursery, Primary &amp; Secondary
            </a>
            <a href="#facilities" className="block text-[#B6ADD4] hover:text-white">
              Facilities
            </a>
            <a href="#news" className="block text-[#B6ADD4] hover:text-white">
              News &amp; Events
            </a>
            <a href="#admissions" className="block text-[#B6ADD4] hover:text-white">
              Admissions Enquiry
            </a>
            <a href="#contact" className="block text-[#B6ADD4] hover:text-white">
              Contact Us
            </a>
          </div>

          <div className="md:col-span-4 space-y-2">
            <p className="font-bold text-[#F5B71A] mb-2">School Portals</p>
            <button onClick={() => onOpenLogin('student')} className="block text-[#B6ADD4] hover:text-white">
              Student Portal
            </button>
            <button onClick={() => onOpenLogin('teacher')} className="block text-[#B6ADD4] hover:text-white">
              Staff Portal
            </button>
            <button onClick={() => onOpenLogin('parent')} className="block text-[#B6ADD4] hover:text-white">
              Parent Portal
            </button>
          </div>
        </div>

        <div className="border-t border-[#2F1D63]/70">
          <div className="max-w-[1240px] mx-auto px-5 sm:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#8E82B8]">
            <p>© {new Date().getFullYear()} {settings.name}. All rights reserved.</p>
            <button
              onClick={() => onOpenLogin('admin')}
              className="text-[#8E82B8] hover:text-[#F5B71A] underline-offset-4 hover:underline transition-colors whitespace-nowrap"
            >
              Admin Login
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
