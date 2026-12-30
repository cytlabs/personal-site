import fs from 'node:fs/promises';
import path from 'node:path';
import site from '../site.config.mjs';

export async function readResumeContent({ root }) {
  const data = JSON.parse(await fs.readFile(path.join(root, 'content/resume.json'), 'utf8'));
  return {
    ...data,
    email: site.email,
    github: site.github,
    sections: [
      { id: 'summary', title: '个人简介' },
      { id: 'capabilities', title: '专业技能' },
      { id: 'experience', title: '工作经历' },
      { id: 'projects', title: '代表项目' },
    ],
  };
}
