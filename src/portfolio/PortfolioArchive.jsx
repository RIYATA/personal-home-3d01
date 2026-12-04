import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ARCHIVE_IMAGES,
  ARCHIVE_NAV,
  PERSONAL_TIMELINE,
  PROJECTS,
} from "./portfolioContent";
import "./portfolio.css";

function ArchiveFigure({ image, label, caption, wide = false, onExpand }) {
  return (
    <figure className={`archive-figure${wide ? " is-wide" : ""}`}>
      <button type="button" onClick={() => onExpand({ ...image, label, caption })}>
        <img src={image.src} alt={image.alt} loading="lazy" />
        <span aria-hidden="true">点击放大 ↗</span>
      </button>
      <figcaption>
        <strong>{label}</strong>
        <p>{caption}</p>
      </figcaption>
    </figure>
  );
}

function ArchiveSection({ id, index, eyebrow, title, intro, children }) {
  return (
    <section className="archive-section" id={`archive-${id}`} data-archive-section={id}>
      <header className="archive-section-heading">
        <span>{index}</span>
        <div>
          <p>{eyebrow}</p>
          <h2>{title}</h2>
          {intro ? <div className="archive-lede">{intro}</div> : null}
        </div>
      </header>
      {children}
    </section>
  );
}

export default function PortfolioArchive({ initialSection = "overview", onClose }) {
  const scrollRef = useRef(null);
  const closeRef = useRef(null);
  const [activeSection, setActiveSection] = useState(initialSection);
  const [expandedImage, setExpandedImage] = useState(null);

  const initialNav = useMemo(
    () => ARCHIVE_NAV.find((item) => item.id === initialSection) || ARCHIVE_NAV[0],
    [initialSection],
  );

  const jumpTo = (id, behavior = "smooth") => {
    const root = scrollRef.current;
    const target = document.getElementById(`archive-${id}`);
    setActiveSection(id);
    if (!root || !target) return;
    const top = root.scrollTop
      + target.getBoundingClientRect().top
      - root.getBoundingClientRect().top
      - 74;
    root.scrollTo({
      top,
      behavior,
    });
  };

  useEffect(() => {
    closeRef.current?.focus();
    const frame = window.requestAnimationFrame(() => jumpTo(initialNav.id, "auto"));
    return () => window.cancelAnimationFrame(frame);
  }, [initialNav.id]);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key !== "Escape") return;
      if (expandedImage) setExpandedImage(null);
      else onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [expandedImage, onClose]);

  const handleScroll = () => {
    const root = scrollRef.current;
    if (!root) return;
    const anchor = root.getBoundingClientRect().top + Math.min(220, root.clientHeight * 0.3);
    let nearest = ARCHIVE_NAV[0].id;
    for (const item of ARCHIVE_NAV) {
      const node = document.getElementById(`archive-${item.id}`);
      if (node && node.getBoundingClientRect().top <= anchor) nearest = item.id;
    }
    setActiveSection(nearest);
  };

  return (
    <div className="portfolio-archive" role="dialog" aria-modal="true" aria-label="雪线个人主页创作档案">
      <aside className="archive-rail">
        <div className="archive-rail-brand">
          <span aria-hidden="true">✦</span>
          <div>
            <strong>Snowline Archive</strong>
            <small>个人主页 · 创作档案</small>
          </div>
        </div>

        <nav aria-label="创作档案章节">
          {ARCHIVE_NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              className={activeSection === item.id ? "is-active" : ""}
              aria-current={activeSection === item.id ? "location" : undefined}
              onClick={() => jumpTo(item.id)}
            >
              <span>{item.index}</span>
              {item.label}
            </button>
          ))}
        </nav>

        <div className="archive-rail-note">
          <span>当前版本</span>
          <p>三渲二角色<br />低模三维场景<br />声音白昼光圈</p>
        </div>
      </aside>

      <div className="archive-scroll" ref={scrollRef} onScroll={handleScroll}>
        <div className="archive-topbar">
          <p><span>{ARCHIVE_NAV.find((item) => item.id === activeSection)?.index}</span> / 08</p>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="关闭创作档案并返回三维旅程">
            返回旅程 <b aria-hidden="true">×</b>
          </button>
        </div>

        <article className="archive-document">
          <ArchiveSection
            id="overview"
            index="00"
            eyebrow="Interactive portfolio / 2026"
            title="把一次转向，做成一段可以进入的旅程。"
            intro={<>这不是把简历贴进游戏里，而是用一条清楚的叙事路线，解释我如何从环境工程、业务现场一路走向前端、三维、AI 与交互设计。</>}
          >
            <div className="archive-cover-grid">
              <blockquote>
                <span>核心句</span>
                “她不是用魔法棒照亮世界，<br />而是用声音把黑夜唱成白昼。”
              </blockquote>
              <dl>
                <div><dt>形式</dt><dd>Three.js 互动个人主页</dd></div>
                <div><dt>角色</dt><dd>小魔女 · 小狗 · 吃草的奶牛猫</dd></div>
                <div><dt>章节</dt><dd>森林 · 雪山 · 缆车 · 牧场 · 营地</dd></div>
                <div><dt>目标</dt><dd>三分钟理解我与我的作品</dd></div>
              </dl>
            </div>
            <ArchiveFigure
              image={ARCHIVE_IMAGES.forestConcept}
              label="VISUAL NORTH STAR"
              caption="黑夜不是纯黑背景，而是需要被声音逐步看见的空间。光圈同时承担叙事、导航和安全感。"
              wide
              onExpand={setExpandedImage}
            />
          </ArchiveSection>

          <ArchiveSection
            id="works"
            index="01"
            eyebrow="Selected work"
            title="不是三个孤立 Demo，而是一套互相支撑的作品。"
          >
            <div className="archive-project-list">
              {PROJECTS.map((project) => (
                <article key={project.number}>
                  <span>{project.number}</span>
                  <div>
                    <p>{project.subtitle}</p>
                    <h3>{project.title}</h3>
                    <div>{project.text}</div>
                  </div>
                  <small>{project.tools}</small>
                </article>
              ))}
            </div>
          </ArchiveSection>

          <ArchiveSection
            id="story"
            index="02"
            eyebrow="Prologue / storyboard"
            title="先让风进来，再让访客掉进故事。"
            intro={<>小魔女和小狗睡在窗边地毯上。访客向下滑动让风吹开魔法书；小狗先滑向书页，小魔女抓住它一同坠落，又被返页风吹散。这个失散让森林的目标自然成立：重新找到小狗。</>}
          >
            <ArchiveFigure
              image={ARCHIVE_IMAGES.intro}
              label="动作研究 · 睡眠"
              caption="低强度开场用呼吸、耳朵和帽尖建立生命感；滚动输入先改变风，再改变角色，不直接播放一段不可控视频。"
              onExpand={setExpandedImage}
            />
            <ol className="archive-beats">
              <li><span>01</span><strong>睡眠</strong><p>角色、魔法书和窗户先建立稳定空间。</p></li>
              <li><span>02</span><strong>风起</strong><p>滚轮/下拖驱动窗帘、地毯与书页。</p></li>
              <li><span>03</span><strong>抓住</strong><p>小魔女主动选择不松手，关系先于奇观。</p></li>
              <li><span>04</span><strong>失散</strong><p>返页风制造森林目标，不借助怪物绑架。</p></li>
            </ol>
          </ArchiveSection>

          <ArchiveSection
            id="forest"
            index="03"
            eyebrow="Chapter one / forest"
            title="森林只教一件事：声音可以带来白昼。"
            intro={<>玩家发声或按住 Space，白昼光圈扩大；只有被光覆盖的爪印才出现。沿爪印抵达洞窟后，稳定的声音让藤蔓分阶段松开，小狗获救并加入旅程。</>}
          >
            <ArchiveFigure
              image={ARCHIVE_IMAGES.forestBlueprint}
              label="森林完整关卡蓝图"
              caption="早期完整游戏版包含主路径、支线、误导路径和回溯。个人主页版从中只截取“声音 → 爪印 → 洞窟 → 重逢”的黄金体验路线。"
              wide
              onExpand={setExpandedImage}
            />
            <div className="archive-mechanic">
              <div><span>INPUT</span><strong>声音 / Space</strong><p>正常哼唱即可，不要求喊叫。</p></div>
              <i aria-hidden="true">→</i>
              <div><span>WORLD</span><strong>白昼光圈</strong><p>半径、亮度和边缘稳定度改变。</p></div>
              <i aria-hidden="true">→</i>
              <div><span>MEANING</span><strong>看见道路</strong><p>光不是奖励，而是继续前进的方法。</p></div>
            </div>
            <ArchiveFigure
              image={ARCHIVE_IMAGES.puppyConcept}
              label="小狗概念研究"
              caption="小狗不是反复被抓走的任务物品。获救之后，它承担陪伴、方向反馈和动作节拍。"
              onExpand={setExpandedImage}
            />
          </ArchiveSection>

          <ArchiveSection
            id="visual"
            index="04"
            eyebrow="Level language"
            title="路线负责可读，场景负责让人想靠近。"
          >
            <div className="archive-figure-pair">
              <ArchiveFigure
                image={ARCHIVE_IMAGES.forestStructure}
                label="森林动线结构"
                caption="用地标、明暗和高度差引导，不依赖持续箭头。"
                onExpand={setExpandedImage}
              />
              <ArchiveFigure
                image={ARCHIVE_IMAGES.journeyRoute}
                label="全旅程平面图"
                caption="山脚、山顶、缆车、牧场和营地对应主页的信息层级。"
                onExpand={setExpandedImage}
              />
            </div>
            <ArchiveFigure
              image={ARCHIVE_IMAGES.mapPreview}
              label="BLENDER MAP STUDY"
              caption="地图负责章节选择和进度记忆；完成一章后书本合上再打开，云雾退去，等待访客主动进入下一站。"
              wide
              onExpand={setExpandedImage}
            />
          </ArchiveSection>

          <ArchiveSection
            id="meadow"
            index="05"
            eyebrow="Chapter four / meadow"
            title="先把草铺成系统，再让奶牛猫低头吃下它。"
            intro={<>这套草地是奶牛猫的牧场：访客先让技能植物长出来，再把青草交给黑白奶牛猫。草地、角色动作与吃草反馈共同把“学习的工具被真正使用”变成看得见的主页设定。</>}
          >
            <ArchiveFigure
              image={ARCHIVE_IMAGES.grassField}
              label="INSTANCED GRASS FIELD · 已验证"
              caption="10,000 个 grass_lod0 实例被拆成 4 × 4 个可视区块；草地约 40 万三角面，风摆与颜色仍由同一份 ShaderMaterial 控制。"
              wide
              onExpand={setExpandedImage}
            />
            <ol className="archive-beats archive-grass-steps">
              <li><span>01 · MASK</span><strong>Alpha 剪影</strong><p>读取 grass.png 的 Alpha 通道并 discard，让低模平面只留下草叶轮廓。</p></li>
              <li><span>02 · INSTANCE</span><strong>批量实例</strong><p>共享同一份几何与材质，不为每簇草单独创建 Mesh。</p></li>
              <li><span>03 · CHUNK</span><strong>区块剔除</strong><p>30 × 30 米草地切成 16 块，镜头外的区块可以跳过绘制。</p></li>
              <li><span>04 · WIND</span><strong>位置风相</strong><p>草根保持稳定，叶尖按高度摆动；世界坐标让每片区域的风相不同。</p></li>
            </ol>
            <div className="archive-pipeline" aria-label="奶牛猫吃草系统流程">
              <span>奶牛猫靠近草地</span><b>→</b><span>低头咬住草束</span><b>→</b><span>循环咀嚼</span><b>→</b><span>牧场完成</span><b>→</b><span>前往篝火</span>
            </div>
            <a className="archive-grass-link" href="?level=grass">
              打开草地 Shader 实验场 <span aria-hidden="true">→</span>
            </a>
          </ArchiveSection>

          <ArchiveSection
            id="craft"
            index="06"
            eyebrow="Character pipeline"
            title="动作不是装饰，它决定故事是否说得通。"
          >
            <div className="archive-figure-pair">
              <ArchiveFigure
                image={ARCHIVE_IMAGES.dogActions}
                label="小狗九动作库"
                caption="睡眠、耳动、迎风滑动、被提起、坠落循环和落地直接服务序章分镜。"
                onExpand={setExpandedImage}
              />
              <ArchiveFigure
                image={ARCHIVE_IMAGES.witchRig}
                label="小魔女绑定测试"
                caption="Q 版角色用三维骨骼获得镜头自由，同时通过 Toon 材质保持绘本气质。"
                onExpand={setExpandedImage}
              />
            </div>
            <div className="archive-pipeline" aria-label="角色资产制作流程">
              <span>角色设定</span><b>→</b><span>Blender 绑定</span><b>→</b><span>动作片段</span><b>→</b><span>GLB 导出</span><b>→</b><span>Three.js 状态机</span>
            </div>
          </ArchiveSection>

          <ArchiveSection
            id="about"
            index="07"
            eyebrow="About / trajectory"
            title="我的路线不是直线，但每次转向都留下了工具。"
          >
            <div className="archive-timeline">
              {PERSONAL_TIMELINE.map((item) => (
                <article key={item.title}>
                  <span>{item.year}</span>
                  <div><h3>{item.title}</h3><p>{item.text}</p></div>
                </article>
              ))}
            </div>
            <p className="archive-personal-note">我喜欢摄影和画画，也持续学习视觉传达与人机交互。现在最感兴趣的事情，是把业务现场的问题、三维表达和 AI 工具组合成真正能提高效率的产品。</p>
          </ArchiveSection>

          <ArchiveSection
            id="contact"
            index="08"
            eyebrow="What I want to build"
            title="寻找能把复杂问题讲清楚、做出来并落到现场的合作。"
          >
            <div className="archive-contact-grid">
              <div><span>01</span><h3>互动叙事与作品集</h3><p>Three.js、三渲二、滚动叙事、空间化信息表达。</p></div>
              <div><span>02</span><h3>工具效率与 AI</h3><p>从真实流程出发，减少重复操作与信息摩擦。</p></div>
              <div><span>03</span><h3>视觉传达与 HCI</h3><p>让系统不仅能运行，也更容易被理解和使用。</p></div>
            </div>
            <footer className="archive-ending">
              <p>邮箱、简历与公开作品链接将在发布版本接入。</p>
              <button type="button" onClick={onClose}>回到雪线旅程 <span aria-hidden="true">→</span></button>
            </footer>
          </ArchiveSection>
        </article>
      </div>

      {expandedImage ? (
        <div className="archive-lightbox" role="dialog" aria-modal="true" aria-label={`${expandedImage.label}大图预览`}>
          <button type="button" onClick={() => setExpandedImage(null)} aria-label="关闭大图">×</button>
          <figure>
            <img src={expandedImage.src} alt={expandedImage.alt} />
            <figcaption><strong>{expandedImage.label}</strong><p>{expandedImage.caption}</p></figcaption>
          </figure>
        </div>
      ) : null}
    </div>
  );
}
