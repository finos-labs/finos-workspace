export interface CommunityLink {
  name: string;
  action: string;
  text: string;
  url: string | null;
}

export const newsletter: CommunityLink = {
  name: "Newsletter",
  action: "Get the newsletter",
  text: "Get news about releases, features and meeting dates by email.",
  url: null,
};

export const channels: CommunityLink[] = [
  { name: "Email group", action: "Join the email group", text: "Ask questions and discuss the project with the maintainers.", url: null },
  { name: "Monthly meeting", action: "Join the monthly meeting", text: "An open meeting. Anyone can attend.", url: null },
  { name: "Social", action: "Follow us", text: "News and discussion on social media.", url: null },
];

export const community: CommunityLink[] = [newsletter, ...channels];

export function communityMenuItem({ name, url }: CommunityLink) {
  return url === null
    ? { type: "html", value: `<span class="communitySoon">${name}<small>Coming soon</small></span>` }
    : { label: name, href: url };
}
