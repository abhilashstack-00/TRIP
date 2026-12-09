-- Sample places for local development. Coordinates are approximate and fees, hype and
-- crowd levels are rough samples taken from the prototype, not real data.

insert into public.places (name, type, state, district, lat, lng, aliases, hype_score, crowd_level, avg_entry_inr) values
  -- Popular main destinations
  ('Manali', 'Town', 'Himachal Pradesh', 'Kullu', 32.2432, 77.1892, '{}', 75, 'Busy', 0),
  ('Rishikesh', 'Town', 'Uttarakhand', 'Dehradun', 30.0869, 78.2676, '{}', 78, 'Busy', 0),
  ('Goa (Panaji)', 'City', 'Goa', 'North Goa', 15.4909, 73.8278, '{goa,panjim}', 80, 'Busy', 0),
  ('Coorg (Madikeri)', 'Town', 'Karnataka', 'Kodagu', 12.4244, 75.7382, '{coorg,kodagu}', 72, 'Medium', 0),
  ('Shillong', 'City', 'Meghalaya', 'East Khasi Hills', 25.5788, 91.8933, '{meghalaya}', 74, 'Medium', 0),
  ('Udaipur', 'City', 'Rajasthan', 'Udaipur', 24.5854, 73.7125, '{}', 70, 'Busy', 0),
  ('Jaipur', 'City', 'Rajasthan', 'Jaipur', 26.9124, 75.7873, '{}', 68, 'Busy', 0),
  ('Varkala', 'Town', 'Kerala', 'Thiruvananthapuram', 8.7379, 76.7163, '{}', 76, 'Medium', 0),
  ('Puducherry', 'City', 'Puducherry', 'Puducherry', 11.9416, 79.8083, '{pondicherry,pondy}', 71, 'Medium', 0),
  ('Mussoorie', 'Town', 'Uttarakhand', 'Dehradun', 30.4598, 78.0644, '{}', 62, 'Busy', 0),
  ('Darjeeling', 'Town', 'West Bengal', 'Darjeeling', 27.0410, 88.2663, '{}', 66, 'Medium', 0),
  ('Gokarna', 'Town', 'Karnataka', 'Uttara Kannada', 14.5479, 74.3188, '{}', 77, 'Medium', 0),
  ('Hampi', 'Heritage', 'Karnataka', 'Vijayanagara', 15.3350, 76.4600, '{}', 73, 'Medium', 600),
  ('Leh', 'Town', 'Ladakh', 'Leh', 34.1526, 77.5771, '{ladakh}', 85, 'Medium', 0),

  -- Around Manali (from the prototype's sample trip)
  ('Solang Valley', 'Valley', 'Himachal Pradesh', 'Kullu', 32.3166, 77.1572, '{solang}', 62, 'Busy', 1200),
  ('Old Manali cafes', 'Cafe', 'Himachal Pradesh', 'Kullu', 32.2580, 77.1760, '{"old manali"}', 70, 'Busy', 600),
  ('Jogini Waterfall', 'Waterfall', 'Himachal Pradesh', 'Kullu', 32.2680, 77.1950, '{jogini,vashisht}', 74, 'Medium', 0),
  ('Sethan igloo village', 'Village', 'Himachal Pradesh', 'Kullu', 32.2195, 77.2310, '{sethan,igloo}', 88, 'Quiet', 1500),
  ('Jibhi', 'Village', 'Himachal Pradesh', 'Kullu', 31.5870, 77.3650, '{tirthan}', 91, 'Quiet', 0),
  ('Jalori Pass', 'Viewpoint', 'Himachal Pradesh', 'Kullu', 31.5390, 77.3780, '{jalori,serolsar}', 80, 'Quiet', 0),
  ('Kasol', 'Village', 'Himachal Pradesh', 'Kullu', 32.0100, 77.3150, '{parvati}', 66, 'Busy', 0),
  ('Tosh', 'Village', 'Himachal Pradesh', 'Kullu', 32.0170, 77.4500, '{}', 84, 'Quiet', 0),
  ('Naggar Castle', 'Heritage', 'Himachal Pradesh', 'Kullu', 32.1180, 77.1680, '{naggar}', 58, 'Medium', 50),
  ('Sissu via Atal Tunnel', 'Viewpoint', 'Himachal Pradesh', 'Lahaul and Spiti', 32.4800, 77.1250, '{sissu,"atal tunnel"}', 79, 'Medium', 0),
  ('Gulaba snow point', 'Viewpoint', 'Himachal Pradesh', 'Kullu', 32.3360, 77.2050, '{gulaba}', 69, 'Medium', 550),
  ('Hampta Pass trek base', 'Trek', 'Himachal Pradesh', 'Kullu', 32.2600, 77.2280, '{hampta,jobra}', 86, 'Quiet', 2500);
