const roleTemplates = {
  "Frontend Developer": {
    topics: ["React/Vue/Angular", "UI/UX implementation", "State management", "CSS/Styling", "Browser rendering & performance", "Web Accessibility (a11y)", "API integration"],
    technicalFocus: "Client-side architecture, component reusability, rendering optimization, and responsive design.",
    behavioralFocus: "Cross-functional collaboration with designers, product sense, and handling changing requirements.",
    evaluationCriteria: ["Clean DOM structure", "Efficient state updates", "Accessibility awareness", "Responsive UI"],
    preferredQuestionTypes: ["Component Design", "UI Debugging", "State Management Deep Dive"]
  },
  "Backend Developer": {
    topics: ["API Design (REST/GraphQL)", "Database Schema Design", "Authentication & Authorization", "Caching Strategies", "Message Queues", "Scaling & Reliability", "Concurrency"],
    technicalFocus: "System architecture, database optimization, handling high throughput, and service reliability.",
    behavioralFocus: "Incident response, technical tradeoffs under pressure, and cross-team API negotiation.",
    evaluationCriteria: ["Scalable architecture", "Efficient data modeling", "Security best practices", "Performance bottlenecks"],
    preferredQuestionTypes: ["System Design", "Database Query Optimization", "Concurrency Handling"]
  },
  "Full Stack Developer": {
    topics: ["End-to-End Architecture", "API Integration", "Database Design", "Frontend Frameworks", "Deployment Pipelines", "Security"],
    technicalFocus: "Bridging frontend and backend seamlessly, end-to-end performance, and full-stack architecture tradeoffs.",
    behavioralFocus: "Owning features end-to-end, balancing technical debt across the stack, and rapid prototyping.",
    evaluationCriteria: ["Holistic system understanding", "API boundary design", "Full-stack debugging", "Tradeoff awareness"],
    preferredQuestionTypes: ["End-to-End Feature Design", "Full Stack Debugging", "API Contract Design"]
  },
  "Data Analyst": {
    topics: ["SQL & Data Querying", "Data Visualization", "A/B Testing", "Metrics Definition", "Statistical Fundamentals", "Business Reasoning"],
    technicalFocus: "Extracting insights from raw data, building robust dashboards, and identifying actionable business metrics.",
    behavioralFocus: "Communicating data insights to non-technical stakeholders, handling ambiguous data requests.",
    evaluationCriteria: ["SQL efficiency", "Business sense", "Clarity of insight presentation", "Metric selection logic"],
    preferredQuestionTypes: ["SQL Query Writing", "Metric Case Studies", "A/B Test Design"]
  },
  "Data Engineer": {
    topics: ["Data Pipelines (ETL/ELT)", "Data Warehousing", "Distributed Processing", "Schema Design", "Data Quality & Validation", "Orchestration"],
    technicalFocus: "Building reliable, scalable data pipelines, optimizing big data processing, and maintaining data lake/warehouse architectures.",
    behavioralFocus: "Handling pipeline failures, managing data quality SLAs, and cross-team data requirement alignment.",
    evaluationCriteria: ["Pipeline robustness", "Data modeling efficiency", "Scalability", "Fault tolerance"],
    preferredQuestionTypes: ["Pipeline Design", "Data Modeling", "ETL Debugging"]
  },
  "Product Manager": {
    topics: ["Product Strategy", "Prioritization", "User Empathy", "Metrics & Analytics", "Go-to-Market", "Stakeholder Management"],
    technicalFocus: "High-level understanding of technical constraints, defining MVP, and mapping business goals to technical requirements.",
    behavioralFocus: "Influencing without authority, handling pushback, managing scope creep, and leading cross-functional teams.",
    evaluationCriteria: ["Product sense", "Prioritization logic", "Clarity of vision", "Stakeholder empathy"],
    preferredQuestionTypes: ["Product Design Case", "Prioritization Scenarios", "Metrics & Launch Strategy"]
  },
  "Machine Learning Engineer": {
    topics: ["ML Algorithms", "Model Deployment & MLOps", "Data Preprocessing", "Evaluation Metrics", "Deep Learning Fundamentals", "Experimentation"],
    technicalFocus: "Training robust models, deploying models to production, monitoring model drift, and optimizing inference latency.",
    behavioralFocus: "Handling failed experiments, balancing research vs engineering, and explaining ML to stakeholders.",
    evaluationCriteria: ["Model selection reasoning", "Production deployment strategies", "Understanding of ML tradeoffs", "Data pipeline awareness"],
    preferredQuestionTypes: ["Model Design", "MLOps & Deployment", "Algorithm Fundamentals"]
  },
  "Generic HR": {
    topics: ["Company Culture Fit", "Past Experience", "Career Goals", "Conflict Resolution", "Strengths & Weaknesses", "Motivation"],
    technicalFocus: "None. Focus entirely on candidate's background, adaptability, and alignment with company values.",
    behavioralFocus: "Communication clarity, emotional intelligence, teamwork, and overall professionalism.",
    evaluationCriteria: ["Communication skills", "Cultural alignment", "Self-awareness", "Professionalism"],
    preferredQuestionTypes: ["Behavioral STAR", "Career Ambition", "Workplace Conflict"]
  },
  "Intern": {
    topics: ["Computer Science Fundamentals", "Data Structures & Algorithms", "Willingness to Learn", "Basic Coding", "Academic Projects"],
    technicalFocus: "Core CS concepts, clean code fundamentals, and algorithmic thinking without requiring deep architectural experience.",
    behavioralFocus: "Coachability, enthusiasm, curiosity, and ability to handle feedback.",
    evaluationCriteria: ["Grasp of fundamentals", "Problem-solving process", "Eagerness to learn", "Clear communication"],
    preferredQuestionTypes: ["Basic Algorithms", "Project Walkthrough", "Fundamentals Check"]
  }
};

module.exports = roleTemplates;
