import {
  ArrowRight,
  ArrowUpRight,
  Baby,
  Cake,
  Check,
  Clock3,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Sparkles,
  Users,
  UsersRound,
} from "lucide-react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import {
  CURRENT_DEMO_USER_ID,
  DEMO_BIRTHDAYS,
  DEMO_EVENTS,
  DEMO_FAMILY_NAME,
  DEMO_MEMBERS,
  DEMO_MEMORIES,
  getMemberById,
} from "../data/demoFamily";
import type { Conversation } from "../data/demoFamily";
import { useChatStore } from "../store/chatStore";

export function DashboardPage() {
  const navigate = useNavigate();
  const conversations = useChatStore((state) => state.conversations);
  const messagesByConversation = useChatStore((state) => state.messagesByConversation);
  const selectConversation = useChatStore((state) => state.selectConversation);

  const currentUser = getMemberById(CURRENT_DEMO_USER_ID);
  const firstName = currentUser.name.split(" ")[0];
  const mainFamilyUnread = conversations.find((c) => c.id === "main-family")?.unreadCount ?? 0;

  const today = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  })
    .format(new Date())
    .toUpperCase();

  function openConversation(conversationId: string) {
    selectConversation(conversationId, true);
    navigate("/demo/chat");
  }

  const featuredConversations = conversations.slice(0, 4);
  const primaryEvent = DEMO_EVENTS[0];
  const primaryMemory = DEMO_MEMORIES[0];
  const memoryAuthor = getMemberById(primaryMemory.authorId);

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" /> {today}
          </div>
          <h1>
            Good evening, {firstName} <span className="wave">✳</span>
          </h1>
          <p className="welcome-subtitle">
            {DEMO_FAMILY_NAME} · {DEMO_MEMBERS.length} members connected
          </p>
        </div>
        <Link to="/demo/chat" className="button button-outline">
          <MessageCircle size={17} /> Open Family Chat
        </Link>
      </div>

      <section className="catchup-card">
        <div className="catchup-orbit orbit-one" />
        <div className="catchup-orbit orbit-two" />
        <div className="catchup-content">
          <div className="catchup-tag">
            <Sparkles size={14} /> FAMILY CATCH-UP AI
          </div>
          <h2>
            A lot can happen
            <br />
            over a cup of chai.
          </h2>
          <p>
            {mainFamilyUnread > 0
              ? `You were away for 3 days — ${mainFamilyUnread} unread messages in Main Family Group.`
              : "See decisions, plan changes, and questions directed at you in seconds."}
          </p>
          <NavLink to="/demo/catch-up" className="button button-light">
            Catch me up <ArrowRight size={16} />
          </NavLink>
        </div>
        <div className="catchup-art" aria-hidden="true">
          <div className="sun-disc" />
          <div className="chai-cup">
            <div className="chai-tea" />
            <div className="cup-handle" />
          </div>
          <div className="steam steam-one" />
          <div className="steam steam-two" />
          <div className="catchup-art-caption">
            little moments,
            <br />
            all in one place
          </div>
        </div>
        <div className="preview-label">
          <span /> SIGNATURE AI
        </div>
      </section>

      <div className="section-heading">
        <div>
          <h2>Your family, lately</h2>
          <p>Conversations, gatherings, and moments from {DEMO_FAMILY_NAME}</p>
        </div>
        <Link to="/chat" className="text-link">
          See all conversations <ArrowRight size={15} />
        </Link>
      </div>

      <div className="dashboard-grid">
        <section className="panel conversations-panel">
          <div className="panel-heading">
            <div>
              <h3>Recent conversations</h3>
            </div>
            <Link to="/chat" className="more-button" aria-label="Open family chat">
              <MoreHorizontal size={20} />
            </Link>
          </div>
          <div className="conversation-list">
            {featuredConversations.map((conv) => {
              const lastMsg = messagesByConversation[conv.id]?.slice(-1)[0];
              const lastSender = lastMsg ? getMemberById(lastMsg.senderId).shortName : "";
              const preview = lastMsg
                ? lastMsg.text || (lastMsg.attachment?.kind === "image" ? "Shared a photo" : "Sent a voice note")
                : conv.subtitle;

              return (
                <button
                  key={conv.id}
                  type="button"
                  className="conversation-row conversation-row-btn"
                  onClick={() => openConversation(conv.id)}
                >
                  <ConversationIcon iconKey={conv.iconKey} />
                  <div className="conversation-copy">
                    <strong>{conv.title}</strong>
                    <span>{lastSender ? `${lastSender}: ${preview}` : preview}</span>
                  </div>
                  <div className="conversation-meta">
                    <span>{lastMsg?.timestamp ?? "Recent"}</span>
                    {conv.unreadCount > 0 && <b>{conv.unreadCount}</b>}
                  </div>
                </button>
              );
            })}
          </div>
          <NavLink to="/chat" className="panel-footer-link">
            Go to family chat <ArrowRight size={15} />
          </NavLink>
        </section>

        <section className="panel events-panel">
          <div className="panel-heading">
            <div>
              <h3>Coming together</h3>
            </div>
            <Link to="/activities" className="more-button" aria-label="View activities">
              <MoreHorizontal size={20} />
            </Link>
          </div>

          {primaryEvent && (
            <div className="event-card">
              <div className="event-date">
                <span>{primaryEvent.month}</span>
                <strong>{primaryEvent.day}</strong>
              </div>
              <div className="event-info">
                <strong>{primaryEvent.title}</strong>
                <span>
                  <Clock3 size={13} /> {primaryEvent.time} · {primaryEvent.location}
                </span>
                <div className="attendee-stack">
                  {primaryEvent.attendeeIds.slice(0, 4).map((id) => {
                    const member = getMemberById(id);
                    return (
                      <span key={id} className={`avatar ${member.avatarTone}`} title={member.name}>
                        {member.initials}
                      </span>
                    );
                  })}
                  <small>{primaryEvent.attendeeIds.length} going</small>
                </div>
              </div>
              <Link to="/activities" className="event-arrow" aria-label={`View ${primaryEvent.title}`}>
                <ArrowUpRight size={16} />
              </Link>
            </div>
          )}

          {DEMO_BIRTHDAYS.map((bday) => (
            <div key={bday.id} className="birthday-card">
              <div className="birthday-icon">
                <Cake size={18} />
              </div>
              <div>
                <strong>Upcoming birthday</strong>
                <span>
                  {bday.label} · in {bday.inDays} days
                </span>
              </div>
              <span className="birthday-sparkle">✦</span>
            </div>
          ))}

          <NavLink to="/activities" className="panel-footer-link">
            Open family calendar <ArrowRight size={15} />
          </NavLink>
        </section>

        <section className="panel activity-panel">
          <div className="panel-heading">
            <div>
              <h3>Recent memories</h3>
            </div>
            <Link to="/memories" className="text-link compact-link">
              View all <ArrowRight size={14} />
            </Link>
          </div>
          <div className="activity-story">
            <div className="story-image">
              <div className="story-sun" />
              <div className="story-hill hill-back" />
              <div className="story-hill hill-front" />
              <span>
                weekend
                <br />
                together
              </span>
            </div>
            <div className="story-copy">
              <div className="story-author">
                <span className={`avatar ${memoryAuthor.avatarTone}`}>{memoryAuthor.initials}</span>
                <span>
                  <strong>{memoryAuthor.shortName}</strong>
                  <small>Shared a memory · {primaryMemory.timeAgo}</small>
                </span>
              </div>
              <p>{primaryMemory.caption}</p>
              <div className="story-reactions">
                <Heart size={15} fill="currentColor" /> {primaryMemory.likes} <span>·</span>{" "}
                <MessageCircle size={15} /> {primaryMemory.comments}
              </div>
            </div>
          </div>
          <div className="activity-footer">
            <span>
              <Check size={14} /> Your family moments stay yours
            </span>
            <Link to="/memories" aria-label="More memories">
              <MoreHorizontal size={18} />
            </Link>
          </div>
        </section>

        <section className="panel family-panel">
          <div className="family-panel-top">
            <div>
              <h3>{DEMO_FAMILY_NAME}</h3>
            </div>
            <Link to="/chat" className="more-button" aria-label="Open family chat">
              <MoreHorizontal size={20} />
            </Link>
          </div>
          <div className="family-avatars">
            {DEMO_MEMBERS.map((member) => (
              <span
                key={member.id}
                className={`avatar avatar-large ${member.avatarTone}`}
                title={`${member.name} — ${member.relation}`}
              >
                {member.initials}
              </span>
            ))}
          </div>
          <div className="family-count">
            <strong>{DEMO_MEMBERS.length} family members</strong>
            <span>Rajesh, Sunita, Arjun, Priya, Amit, Ananya &amp; Meera</span>
          </div>
          <div className="family-rule" />
          <Link to="/chat" className="family-invite">
            <span className="invite-icon">
              <MessageCircle size={16} />
            </span>
            Jump into family conversations
            <ArrowRight size={15} />
          </Link>
        </section>
      </div>

      <footer className="page-footer">
        <span>
          Made for the people who feel like home <Heart size={13} fill="currentColor" />
        </span>
        <span>Demo Mode · {DEMO_FAMILY_NAME}</span>
      </footer>
    </>
  );
}

function ConversationIcon({ iconKey }: { iconKey: Conversation["iconKey"] }) {
  if (iconKey === "family") {
    return (
      <div className="conversation-icon conversation-family">
        <UsersRound size={19} />
      </div>
    );
  }
  if (iconKey === "cousins" || iconKey === "siblings") {
    return (
      <div className="conversation-icon conversation-cousins">
        <Baby size={19} />
      </div>
    );
  }
  if (iconKey === "direct") {
    return (
      <div className="conversation-icon conversation-parents">
        <Heart size={18} />
      </div>
    );
  }
  return (
    <div className="conversation-icon conversation-family">
      <Users size={19} />
    </div>
  );
}
